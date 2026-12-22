'use client';
import {useEffect, useRef, useMemo, useState} from 'react';

const themes=['Фиолетовые волны','Голубое стекло','Изумрудные грани','Синие линии','Геометрия','Янтарь'];
type Series={days:number;counts:number[];start:number;step:number};
type Live={guildName?:string;online:boolean;updated:number;discordState:string;telegram:string;channelName?:string;historyAvailable:boolean;historyAt:number;chatAt:number;members:Member[];discord:DiscordMember[];voice:Voice;games:Game[];messages:Message[];sessions:{discordUserId:string;channelId:string}[];activity:Series|null}
type Tab='home'|'members'|'stats'|'integrations';
type User={id:string;displayName:string|null;links:{platform:string;username:string|null;platformId:string}[];roles:{role:{title:string;key:string;permissions:string[]}}[]};
type Member={id:string;displayName:string|null;links:{platform:string;username:string|null;platformId:string}[];roles:{role:{title:string;key:string}}[];bans:{id:string;reason:string;platform:string}[]};
type DiscordMember={online?:boolean;bot?:boolean;discordUserId:string;username:string;displayName:string|null;guildId:string};
type Voice={leaderboard:{discordUserId:string;displayName:string;seconds:number}[];totalSessions:number};
type Game={gameName:string;seconds:number};
type Message={id:string;platform:string;authorName:string;content:string;createdAt:string};
type Config={id:string;platform:string;externalId:string;bridgeEnabled:boolean;telegramChatId:string|null;discordChannelId:string|null};
const API='/api';
declare global{interface Window{discordichLive?:boolean;Telegram?:{WebApp:{initData:string;initDataUnsafe?:{user?:{id:number}};ready:()=>void;expand:()=>void}}}}

export default function Home(){
 const [local,setLocal]=useState(false);
 const [live,setLive]=useState<Live|null>(null);
 const [token,setToken]=useState(''); const [user,setUser]=useState<User|null>(null); const [tab,setTab]=useState<Tab>('home');
 const scroll=useRef<HTMLDivElement>(null);
 useEffect(()=>{scroll.current?.scrollTo(0,0)},[tab]);
 const [panel,open]=useState('');
 const [profile,setProfile]=useState({name:'',logo:''});
 const [detail,select]=useState({name:'',id:'',platform:'',roles:'',bans:''});
 const [activity,setActivity]=useState<Series|null>(null);
 const profileKey=local?'discordich-local-header':'hub-profile-'+user?.id;
 useEffect(()=>{if(user||local)try{const stored=localStorage.getItem(profileKey);setProfile(stored?JSON.parse(stored):{name:'',logo:''})}catch{}},[profileKey,user,local]);
 const [revision,refresh]=useState(0);
 const [theme,setTheme]=useState(0);
 useEffect(()=>{try{const n=Number(localStorage.getItem('hub-theme'));if(themes[n])setTheme(n)}catch{}},[]);

 const [members,setMembers]=useState<Member[]>([]); const [discordMembers,setDiscordMembers]=useState<DiscordMember[]>([]); const [voice,setVoice]=useState<Voice|null>(null); const [games,setGames]=useState<Game[]>([]); const [messages,setMessages]=useState<Message[]>([]);
 const [configs,setConfigs]=useState<Config[]>([]); const [memberTab,setMemberTab]=useState<'telegram'|'discord'>('telegram'); const [memberFilter,setMemberFilter]=useState('all'); const [search,setSearch]=useState(''); const [period,setPeriod]=useState('7');
 const [saving,setSaving]=useState(false);
 const [loading,setLoading]=useState(false); const [error,setError]=useState(''); const [toast,setToast]=useState('');
 async function request(path:string,init:RequestInit={}){const r=await fetch(`${API}${path}`,{...init,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{}) ,...(init.headers??{})}});const data=await r.json();if(!r.ok)throw new Error(data.error??`HTTP ${r.status}`);return data;}
 useEffect(()=>{if(window.discordichLive){setLocal(true);setMemberTab('discord');return}const tg=window.Telegram?.WebApp;tg?.ready();tg?.expand();const initData=tg?.initData??'';if(initData)request('/auth/telegram',{method:'POST',body:JSON.stringify({initData})}).then(x=>setToken(x.token)).catch(e=>setError(e.message));else setError('Откройте Mini App через кнопку /start в личном чате с ботом.');},[]);
 useEffect(()=>{if(!token)return;request('/me').then(setUser).catch(e=>setError(e.message));},[token]);
 const [sessions,setSessions]=useState<{discordUserId:string;channelId:string}[]>([]);
 const canManage=user?.roles.some(({role})=>['owner','chief_admin','admin'].includes(role.key) && role.permissions.some(p=>p==='*'||p==='bridge.manage'));
 async function loadAll(valid:()=>boolean){setLoading(true);try{const days=period==='all'?90:Number(period);
 if(local){
  const res=await fetch('/api/live?days='+days,{cache:'no-store',headers:{'X-Discordich':'local'},signal:AbortSignal.timeout(12000)});
  if(!res.ok)throw Error('Локальный источник недоступен');
  const data:Live=await res.json();
  if(!valid())return;
  setLive(data);setMembers(data.members);setDiscordMembers(data.discord);setSessions(data.sessions);
  setActivity(data.activity);setGames(data.games);setMessages(data.messages);setVoice(data.voice);setError('');return
 }
 const [m,d,v,g,msg,c,current,chart]=await Promise.all([request('/members'),request('/discord/members'),request(`/voice/summary?days=${days}`),request(`/games/summary?days=${days}`),request(`/messages?hours=${Math.min(days*24,168)}`),canManage?request('/bridge/config'):[],request('/voice/current'),tab==='stats'?request('/messages/activity?days='+days):null]);if(!valid())return;setError("");setActivity(chart);setSessions(current);setMembers(m);setDiscordMembers(d);setVoice(v);setGames(g.games??[]);setMessages(msg);setConfigs(c);}catch(e){if(valid()){if(local)setLive(null);setError((e as Error).message)}}finally{if(valid())setLoading(false);}}
 useEffect(()=>{if(!local&&(!token||!user))return;let active=true,busy=false;const refresh=()=>{if(active&&!document.hidden&&!busy){busy=true;void loadAll(()=>active).finally(()=>{busy=false})}};refresh();const timer=setInterval(refresh,30000);document.addEventListener("visibilitychange",refresh);return()=>{active=false;clearInterval(timer);document.removeEventListener("visibilitychange",refresh)};},[token,user,period,revision,tab,local]);
 async function toggleBridge(platform:'TELEGRAM'|'DISCORD',enabled:boolean){if(saving)return;setSaving(true);setError('');setToast('');try{const current=configs.find(c=>c.platform===platform);const body={platform,externalId:current?.externalId??(platform==='DISCORD'?'bridge-channel':'bridge-chat'),bridgeEnabled:enabled,telegramChatId:current?.telegramChatId??'',discordChannelId:current?.discordChannelId??''};const saved=await request('/bridge/config',{method:'PUT',body:JSON.stringify(body)});setConfigs(x=>[...x.filter(c=>c.platform!==platform),saved]);setToast('Настройка интеграции сохранена');}catch(e){setError((e as Error).message);}finally{setSaving(false)}}
 const filteredTelegram=useMemo(()=>members.flatMap(m=>m.links.filter(l=>l.platform==='TELEGRAM').map(l=>({m,l}))).filter(x=>`${x.l.username??''} ${x.l.platformId}`.toLowerCase().includes(search.toLowerCase())).filter(x=>memberFilter==='all'||(memberFilter==='moderators'&&x.m.roles.some(r=>/admin|moder/i.test(r.role.key)))||(memberFilter==='muted'&&x.m.bans.length>0)),[members,search,memberFilter]);
 const community=local?members.filter(m=>m.links.some(l=>l.platform==='DISCORD')):members;
 const online=new Set(sessions.map(s=>s.discordUserId)).size; const activeChannels=new Set(sessions.map(s=>s.channelId)).size;
 return <main className="manager" data-dev={process.env.NODE_ENV==="development"} data-theme={theme}>
 {local&&<div className="sync-status" role="status">{live?.online?'Discord · '+live.discord.length+' участников':'Discord · '+(live?.discordState||'Нет данных')} · {live?new Date(live.updated).toLocaleTimeString('ru-RU'):'Синхронизация'}</div>}
 <div className="viewport" ref={scroll}>
  <section className="server-card"><div className="server-glow"/><div className="server-logo">{profile.logo?<img src={profile.logo} alt=""/>:<svg width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round"><path d="M5 14v5m6-11v16m5-13v10m5-16v22m6-15v8"/></svg>}</div><div><div className="server-kicker">DISCORDICH</div><h1>{profile.name||live?.guildName||'Discordich'}</h1><span className="online"><i/> В голосе · {(local?!live?.online:!user)?'—':online}</span></div><button className="icon-button" onClick={()=>open('Оформление шапки')} disabled={!user&&!local} aria-label="Настроить шапку"><Glyph id="settings"/></button></section>
 <div className="themes" role="group" aria-label="Оформление"><b>{themes[theme]}</b>{themes.map((name,i)=><button key={name} data-theme={i} aria-label={name} title={name} aria-pressed={i===theme} onClick={()=>{setTheme(i);try{localStorage.setItem('hub-theme',String(i))}catch{}}}/>)}</div>
  {loading&&<progress aria-label="Обновление"/>}{error&&<div className="notice error">{error}</div>}{toast&&<div className="notice success">{toast}</div>}
  {local&&!live?<Empty text={loading?'Загрузка данных…':'Нет связи с локальной панелью'}/>:!local&&!user?null:<>
 {local&&!live?.online&&tab!=='integrations'&&tab!=='members'?<Empty text={live?.discordState||'Discord недоступен'}/>:null}
 {tab==='home'&&(!local||live?.online)&&<HomeView live={live} open={open} refresh={()=>refresh(x=>x+1)} members={community} online={online} channels={activeChannels} pending={community.filter(m=>m.roles.length===0).length} messages={messages} onNavigate={setTab} />}
  {tab==='members'&&<MembersView live={live} add={()=>open('Добавить участника')} show={(platform,id,name)=>{
 const m=members.find(x=>x.links.some(l=>l.platform===platform&&l.platformId===id));
 select({platform,id,name,roles:m?.roles.map(r=>r.role.title).join(', ')||'Нет данных',bans:m?.bans.map(b=>b.reason).join(', ')||'Нет данных'});open('Карточка участника');
 }} memberTab={memberTab} setMemberTab={setMemberTab} search={search} setSearch={setSearch} filter={memberFilter} setFilter={setMemberFilter} telegram={filteredTelegram} discord={discordMembers} />}
  {tab==='stats'&&(!local||live?.online)&&<StatsView live={live} activity={activity} period={period} setPeriod={setPeriod} voice={voice} games={games} messages={messages} />}
  {tab==='integrations'&&(live?<LiveServices data={live}/>:canManage?<IntegrationsView status={saving?"Сохранение…":error||toast} saving={saving} clear={()=>{setToast("");setError("")}} configs={configs} toggle={toggleBridge} />:<div className="notice">Управление интеграциями доступно администраторам.</div>)}
  </>}
 {panel&&<Sheet title={panel} close={()=>open('')}>
 {panel==='Оформление шапки'&&<Profile value={{...profile,name:profile.name||live?.guildName||'Discordich'}} save={next=>{localStorage.setItem(profileKey,JSON.stringify(next));setProfile(next);open('')}}/>}
 {panel==='Добавить участника'&&<Invite platform={memberTab}/>}
 {panel==='Карточка участника'&&<><h3>{detail.name}</h3><p>{detail.platform} · {detail.id}</p><p>Роли: {detail.roles}</p><p>Ограничения: {detail.bans}</p><Copy value={detail.id}/></>}
 {panel==='Роли'&&<><p>Назначения среди загруженных участников</p>{community.map(m=><div className="stat-line" key={m.id}><b>{m.displayName||m.links[0]?.username||m.id}</b><span>{m.roles.map(r=>r.role.title).join(', ')||'Без роли'}</span></div>)}{!community.length&&<Empty text="Участников пока нет"/>}</>}
 {panel==='Модерация'&&<><p>{local?"Активные тайм-ауты Discord":"Ограничения среди загруженных участников"}</p>{members.flatMap(m=>m.bans.map(b=><div key={b.id} className="panel"><b>{m.displayName||m.id} · {b.platform}</b><p>{b.reason}</p></div>))}{!members.some(m=>m.bans.length)&&<Empty text="Нет ограничений"/>}</>}
 </Sheet>}
 </div>
 <nav aria-label="Разделы" className="bottom-nav">{([['home','⌂','Главная'],['members','♙','Участники'],['integrations','⇄','Интеграции'],['stats','▥','Статистика']] as [Tab,string,string][]).map(([id,icon,label])=><button key={id} aria-current={tab===id?"page":undefined} className={tab===id?'nav-active':''} onClick={()=>setTab(id)}><span aria-hidden="true"><Glyph id={icon}/></span>{label}</button>)}</nav>
 </main>
}
function HomeView(p:{live:Live|null;open:(v:string)=>void;refresh:()=>void;members:Member[];online:number;channels:number;pending:number;messages:Message[];onNavigate:(t:Tab)=>void}){return <section className="content"><div className="section-title"><div><span className="eyebrow">СВОДКА</span><h2>Главная</h2></div><span className="live-pill"><Glyph id="↻"/> 30 сек</span></div><div className="metric-grid"><Metric icon="♙" label="Участники" value={p.members.length||0} tone="purple"/><Metric icon="◉" label="В голосе" value={p.online} tone="cyan"/><Metric icon="▦" label="Каналы" value={p.channels} tone="orange"/><Metric icon="◌" label="Без роли" value={p.pending} tone="green"/></div><h3>Быстрые действия</h3><div className="quick-grid"><Quick icon="♙" text="Участники" onClick={()=>p.onNavigate('members')}/><Quick icon="✦" text="Статистика" onClick={()=>p.onNavigate('stats')}/><Quick icon="⇄" text="Интеграции" onClick={()=>p.onNavigate('integrations')}/><Quick icon="♜" text="Роли" onClick={()=>p.open('Роли')}/><Quick icon="◇" text="Модерация" onClick={()=>p.open('Модерация')}/><Quick icon="↻" text="Обновить" onClick={p.refresh}/></div><h3>Последняя активность{p.live?.channelName?' · #'+p.live.channelName:''}</h3><div className="activity-card">{p.messages.length?p.messages.slice(0,5).map(m=><div className="activity" key={m.id}><div className="avatar source">{m.authorName.slice(0,1).toUpperCase()}<span aria-label={m.platform}><Brand telegram={m.platform==="TELEGRAM"}/></span></div><div><b>{m.authorName}</b><p>{m.content.slice(0,80)}</p></div><time>{new Date(m.createdAt).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}</time></div>):<Empty text={p.live&&!p.live.historyAvailable?"История канала недоступна":"Нет сообщений за выбранный период"}/>}</div></section>}
function MembersView(p:{live:Live|null;add:()=>void;show:(platform:string,id:string,name:string)=>void;memberTab:'telegram'|'discord';setMemberTab:(x:'telegram'|'discord')=>void;search:string;setSearch:(x:string)=>void;filter:string;setFilter:(x:string)=>void;telegram:{m:Member;l:{username:string|null;platformId:string}}[];discord:DiscordMember[]}){return <section className="content"><div className="section-title"><div><span className="eyebrow">СООБЩЕСТВО</span><h2>Участники</h2></div>{!p.live&&<button className="primary" onClick={p.add}>+ Добавить</button>}</div><div className="segmented"><button aria-pressed={p.memberTab==='telegram'} className={p.memberTab==='telegram'?'selected':''} onClick={()=>p.setMemberTab('telegram')}>Telegram</button><button aria-pressed={p.memberTab==='discord'} className={p.memberTab==='discord'?'selected':''} onClick={()=>p.setMemberTab('discord')}>Discord</button></div>{p.live&&<p className="source-note">{p.memberTab==="telegram"?p.live.telegram+" · Только владелец, группа не настроена":p.live.online?p.discord.length+" на сервере · "+p.discord.filter(m=>m.online).length+" в сети · включая ботов":p.live.discordState}</p>}<div className="search"><span>⌕</span><input aria-label="Поиск по нику или ID" value={p.search} onChange={e=>p.setSearch(e.target.value)} placeholder="Поиск по нику или ID..."/></div>{!p.live&&p.memberTab==='telegram'&&<div className="filters">{[['all','Все'],['moderators','Модераторы'],['muted','Ограничения']].map(([id,label])=><button key={id} aria-pressed={p.filter===id} className={p.filter===id?'filter-active':''} onClick={()=>p.setFilter(id)}>{label}</button>)}</div>}<div className="member-list">{p.memberTab==='telegram'?p.telegram.map(x=><div className="member-row" key={x.m.id}><div className="avatar purple">{(x.l.username??x.l.platformId).slice(0,1).toUpperCase()}</div><div className="member-main"><b>{x.l.username??x.l.platformId}</b><small>Telegram ID: {x.l.platformId}</small></div><span className="role">{x.m.roles[0]?.role.title??'—'}</span><button aria-label={"Меню Telegram · "+(x.l.username||x.l.platformId)} onClick={()=>p.show('TELEGRAM',x.l.platformId,x.l.username??x.l.platformId)}>•••</button></div>):p.discord.filter(m=>`${m.displayName??''} ${m.username} ${m.discordUserId}`.toLowerCase().includes(p.search.toLowerCase())).map(m=><div className="member-row" key={`${m.guildId}-${m.discordUserId}`}><div className="avatar blue">{(m.displayName??m.username).slice(0,1).toUpperCase()}</div><div className="member-main"><b>{m.online&&<i className="presence" aria-label="В сети"/>}{m.displayName??m.username}{m.bot?" · Бот":""}</b><small>@{m.username} · {m.discordUserId}</small></div><button aria-label={"Меню Discord · "+m.username} onClick={()=>p.show('DISCORD',m.discordUserId,m.displayName??m.username)}>•••</button></div>)}{(p.memberTab==="telegram"?!p.telegram.length:!p.discord.some(m=>[m.displayName,m.username,m.discordUserId].join(" ").toLowerCase().includes(p.search.toLowerCase())))&&<Empty text="Участники не найдены"/>}</div></section>}
function StatsView(p:{live:Live|null;activity:Series|null;period:string;setPeriod:(x:string)=>void;voice:Voice|null;games:Game[];messages:Message[]}){return <section className="content"><div className="section-title"><div><span className="eyebrow">АНАЛИТИКА</span><h2>Статистика</h2></div></div><div className="periods">{[['1','24ч'],['7','7 дней'],['30','30 дней'],['all','90 дней']].map(([id,l])=><button key={id} aria-pressed={p.period===id} className={p.period===id?'filter-active':''} onClick={()=>p.setPeriod(id)}>{l}</button>)}</div><div className="metric-grid"><Metric icon="◉" label="Голосовые сессии" value={p.voice?.totalSessions??0} tone="cyan"/><Metric icon="✦" label="Игр" value={p.games.length} tone="purple"/></div>{p.live&&<p className="source-note">Голос и игры учитываются только за время наблюдения. Сообщения{p.live.channelName?" · #"+p.live.channelName:""}.</p>}{p.live&&!p.live.historyAvailable?<Empty text="История канала недоступна"/>:<Activity key={p.period} data={p.activity} days={p.period==="all"?90:Number(p.period)}/>}<div className="two-col"><div className="panel"><h3>Голосовая активность</h3><b className="big-number">{p.voice?.totalSessions??0}</b><small> сессий</small>{p.voice?.leaderboard.slice(0,4).map(x=><div className="stat-line" key={x.discordUserId}><span>{x.displayName}</span><b>{x.seconds<60?"< 1 мин":Math.round(x.seconds/60)+" мин"}</b></div>)}</div><div className="panel"><h3>Игровая активность</h3>{p.games.length?p.games.slice(0,5).map(g=><div className="stat-line" key={g.gameName}><span>{g.gameName}</span><b>{g.seconds<60?"< 1 мин":Math.round(g.seconds/60)+" мин"}</b></div>):<Empty text="Нет данных"/>}</div></div></section>}
function IntegrationsView(p:{status:string;saving:boolean;clear:()=>void;configs:Config[];toggle:(platform:'TELEGRAM'|'DISCORD',enabled:boolean)=>void}){const [settings,setSettings]=useState(false);const tg=p.configs.find(x=>x.platform==='TELEGRAM')?.bridgeEnabled??false;const dc=p.configs.find(x=>x.platform==='DISCORD')?.bridgeEnabled??false;return <section className="content"><div className="section-title"><div><span className="eyebrow">СЕРВИСЫ</span><h2>Интеграции</h2></div></div><p className="muted">{"Показаны настройки маршрутов. Подключение ботов не проверено."}</p><div className="integration-card"><Service icon={<Brand telegram/>} name="Telegram Bot" status={tg?("Маршрут включён"):("Маршрут выключен")}/><Service icon={<Brand/>} name="Discord Bot" status={dc?("Маршрут включён"):("Маршрут выключен")}/></div><button className="primary" onClick={()=>{p.clear();setSettings(true)}}>Настроить интеграцию</button>{settings&&<Sheet title="Маршрутизация сообщений" close={()=>{p.clear();setSettings(false)}}><p>{"Изменения применяются сразу после переключения."}</p><fieldset disabled={p.saving} className="panel switches"><Switch label="Discord → Telegram" value={dc} onChange={v=>p.toggle('DISCORD',v)} /><Switch label="Telegram → Discord" value={tg} onChange={v=>p.toggle('TELEGRAM',v)} /></fieldset><p role="status">{p.status}</p><div className="panel"><h3>Сопоставление каналов</h3><p className="muted">Адреса каналов задаются на сервере. Переключатели показывают настройки пересылки, а не состояние подключения ботов.</p></div></Sheet>}</section>}
function Metric(p:{icon:string;label:string;value:string|number;tone:string}){return <div className={`metric ${p.tone}`}><span><Glyph id={p.icon}/></span><small>{p.label}</small><b>{p.value}</b></div>};function Quick(p:{icon:string;text:string;onClick:()=>void}){return <button className="quick" aria-label={p.text} onClick={p.onClick}><span><Glyph id={p.icon}/></span><b>{p.text}</b><em>›</em></button>};function Service(p:{icon:React.ReactNode;name:string;status:string}){return <div className="service"><span className="service-icon">{p.icon}</span><div><b>{p.name}</b><small><i/> {p.status}</small></div></div>};function Switch(p:{label:string;value:boolean;onChange:(v:boolean)=>void}){return <label className="switch-row"><span>{p.label}</span><input type="checkbox" checked={p.value} onChange={e=>p.onChange(e.target.checked)}/><i className="switch"/></label>};function Empty(p:{text:string}){return <div className="empty">{p.text}</div>}

function Activity({data,days}:{data:Series|null;days:number}){
 const [selected,select]=useState<number|null>(null);
 if(!data||days!==data.days)return <Empty text="Загрузка графика…"/>;
 const {counts,start,step}=data;
 const total=counts.reduce((sum,n)=>sum+n,0);
 const period=days===1?'24 часа':days+' дней';
 if(!total)return <div className="panel"><h3>Сообщения · {period}</h3><Empty text="Нет сообщений за выбранный период"/></div>;
 const top=Math.ceil(Math.max(...counts)/4)*4;
 const last=counts.length-1;
 const index=selected??last;
 const at=(i:number)=>new Date(start+i*step);
 const time=(d:Date)=>d.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
 const date=(d:Date)=>d.toLocaleDateString('ru-RU',{day:'2-digit',month:'2-digit'});
 const stamp=(d:Date)=>date(d)+' '+time(d);
 const range=stamp(at(index))+' – '+stamp(at(index+1));
 const x=(i:number)=>100*i/last;
 const y=(i:number)=>100-counts[i]*100/top;
 const points=counts.map((_,i)=>[x(i),y(i)].join(',')).join(' ');
 const unit=days===1?'2 часа':days===90?'6 суток':'24 часа';
 return <section className="panel chart">
 <h3>Сообщения · {period}</h3>
 <div className="summary">Всего <b>{total.toLocaleString('ru-RU')}</b> · {counts.length} × {unit}</div>
 <div className="plot">
 <div className="scale">{[4,3,2,1,0].map(i=><span key={i}>{i*top/4}</span>)}</div>
 <div className="graph" role="slider" tabIndex={0} aria-label="Сообщения по интервалам" aria-valuemin={1} aria-valuemax={counts.length} aria-valuenow={index+1} aria-valuetext={range+', сообщений: '+counts[index]}
 onKeyDown={e=>{
 const keys:Record<string,number>={ArrowLeft:index-1,ArrowDown:index-1,ArrowRight:index+1,ArrowUp:index+1,Home:0,End:last};
 if(Object.prototype.hasOwnProperty.call(keys,e.key)){e.preventDefault();select(Math.min(last,Math.max(0,keys[e.key])))}
 }}
 onPointerDown={e=>{e.currentTarget.focus({preventScroll:true});choose(e)}}
 onPointerMove={e=>{if(e.pointerType==='mouse'||e.buttons)choose(e)}}>
 <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
 <polygon points={'0,100 '+points+' 100,100'} fill="currentColor" opacity=".16"/>
 <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round"/>
 </svg>
 {counts.map((n,i)=><i key={i} className={i===index?'chosen':''} style={{left:x(i)+'%',top:y(i)+'%'}}/>)}
 <b className="bubble" style={{left:'clamp(22px,'+x(index)+'%,100% - 22px)',top:y(index)+'%'}}>{counts[index]}</b>
 <div className="dates">{[0,Math.round(last/3),Math.round(2*last/3),last].map(i=><span key={i} style={{left:x(i)+'%'}}>{days===1?time(at(i)):date(at(i))}</span>)}</div>
 </div></div>
 <div className="reading"><b>{range}</b><span>Сообщений за интервал · {counts[index]}</span></div>
 <small>Местное время. Выберите точку касанием или стрелками ← →.</small>
 </section>;
 function choose(e:React.PointerEvent<HTMLDivElement>){
 const rect=e.currentTarget.getBoundingClientRect();
 select(Math.min(last,Math.max(0,Math.round((e.clientX-rect.left)*last/rect.width))));
 }
}
function Sheet({title,close,children}:{title:string;close:()=>void;children:React.ReactNode}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const node=ref.current!;const trigger=document.activeElement;node.showModal();return()=>{node.close();if(trigger instanceof HTMLElement)trigger.focus()}},[]);
 return <dialog ref={ref} aria-label={title} onCancel={close}>
 <div className="section-title"><h2>{title}</h2><button onClick={close} aria-label="Закрыть">✕</button></div>{children}</dialog>
}
function Copy({value}:{value:string}){
 const [label,set]=useState('Скопировать');
 return <button className="primary" onClick={async()=>{try{await navigator.clipboard.writeText(value);set('Скопировано')}catch{set('Выделите и скопируйте вручную')}}}>{label}</button>
}
function Invite({platform}:{platform:string}){
 const tg=platform==='telegram';
 const url=tg?process.env.NEXT_PUBLIC_TELEGRAM_INVITE:process.env.NEXT_PUBLIC_DISCORD_INVITE;
 return <><p>{tg?'Для появления в списке участнику нужно открыть бота и нажать /start.':'Участник появится после вступления на сервер и синхронизации с Discord.'}</p>
 {url?<><p>{url}</p><Copy value={url}/></>:<div className="notice">Ссылка пока не задана. Скопируйте приглашение в {tg?'Telegram':'Discord'}.</div>}</>
}
function Profile({value,save}:{value:{name:string;logo:string};save:(v:typeof value)=>void}){
 const [name,setName]=useState(value.name),[logo,setLogo]=useState(value.logo),[error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 return <form onSubmit={e=>{e.preventDefault();try{save({name:name.trim(),logo})}catch{setError('Не удалось сохранить на устройстве')}}}>
 <p>Название и логотип видны только вам в шапке Discordich. Они сохраняются в этом браузере на этом устройстве. Профили Telegram и Discord не изменятся.</p>
 <label>Название в шапке<input required maxLength={32} value={name} onChange={e=>setName(e.target.value)}/></label>
 {logo&&<><img width="64" height="64" alt="Логотип" src={logo}/><button type="button" onClick={()=>setLogo('')}>Удалить логотип</button></>}
 <label className="upload"><span>Выбрать логотип</span><small>PNG, JPEG или WebP до 3 МБ</small><input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={async e=>{
 const file=e.target.files?.[0];if(!file)return;e.target.value='';
 setBusy(true);setError('');
 try{
 if(file.size>3000000||!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error();
 const img=await createImageBitmap(file),c=document.createElement('canvas');
 c.width=c.height=192;
 const side=Math.min(img.width,img.height);
 c.getContext('2d')!.drawImage(img,(img.width-side)/2,(img.height-side)/2,side,side,0,0,192,192);
 img.close();setLogo(c.toDataURL('image/png'));
 }catch{setError('Выберите PNG, JPEG или WebP до 3 МБ')}finally{setBusy(false)}
 }}/></label>
 {error&&<p role="alert">{error}</p>}
 <button className="primary" disabled={busy||!name.trim()}>Сохранить</button></form>
}
function Brand({telegram=false}:{telegram?:boolean}){
 return <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
 {telegram?<><circle cx="18" cy="18" r="18" fill="#259edb"/><path fill="white" d="M7 17.5 27 9q1.6-.6 1.2 1.5l-3.1 15.8q-.4 1.5-2 .5l-7-5.2q-.9-.7.2-1.6l7.1-6.7q.7-.9-.5-.3l-10 6.5-5.6-1.6q-1-.3-.3-.4"/></>:<><rect width="36" height="36" rx="11" fill="#5865f2"/><path fill="white" d="M10 10q3-1.5 5-1.6l.8 1.7q2-.4 4.4 0l.8-1.7q3 .4 5 1.6 4 6 4 13-3 2.5-7 3.5l-1.5-2.2 2.5-1.2-.7-.6q-5.3 2.2-10.6 0l-.7.6 2.5 1.2-1.5 2.2Q9 25.5 6 23q0-7 4-13"/><g fill="#5865f2"><ellipse cx="14" cy="18" rx="2.1" ry="2.6"/><ellipse cx="22" cy="18" rx="2.1" ry="2.6"/></g></>}
 </svg>
}

const paths: Record<string,string> = {
 "⌂":"M3 10 12 3l9 7v10H15v-7H9v7H3Z",
 "♙":"M14 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM3 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M17 5a4 4 0 0 1 0 7m2 3q3 1 3 6",
 "⇄":"M3 7h17l-4-4m5 14H4l4 4",
 "▥":"M4 20v-6m8 6V4m8 16V9",
 "✦":"M3 19V5m0 14h18M6 14l5-5 4 3 6-7",
 "◉":"M9 6a3 3 0 1 1 6 0v6a3 3 0 0 1-6 0ZM5 11a7 7 0 0 0 14 0m-7 7v4",
 "▦":"M10 3 6 21M18 3l-4 18M4 9h17M3 15h17",
 "◌":"M14 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM3 21q0-6 7-6 4 0 5 2m2-5h5",
 "♜":"M3 6l5 5 4-7 4 7 5-5-2 12H5Zm3 15h12",
 "◇":"M12 2 3 6v6q0 6 9 10 9-4 9-10V6ZM8 12l3 3 5-6",
 "↻":"M20 10a8 8 0 1 0-1 7m1-13v6h-6",
 settings:"M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z"
}
function Glyph({id}:{id:string}){
 return <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8"><path d={paths[id]}/></svg>
}

function LiveServices({data}:{data:Live}){
 return <section className="content">
 <h2>Интеграции</h2>
 <Service icon={<Brand/>} name="Discord" status={data.discordState}/>
 <Service icon={<Brand telegram/>} name="Telegram" status={data.telegram}/>
 <div className="panel"><h3>Источники данных</h3>
 <p>Discord · {data.guildName||'Нет связи'}</p>
 <p>{data.historyAvailable?'#'+data.channelName+' · '+new Date(data.historyAt).toLocaleTimeString('ru-RU'):'История канала недоступна'}</p>
 <p className="source-note">Telegram показывает только личный чат владельца. Групповой чат не настроен.</p>
 <p className="source-note">Панель работает в режиме чтения. Пересылка отключена.</p></div></section>
}
