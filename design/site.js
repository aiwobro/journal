'use strict';
// Content and all changes live only in this tab. No requests or real authentication.
const $=s=>document.querySelector(s);
const site=$('#site'),panel=$('#panel'),picker=$('#picker');
/*COMMON*/
const names={A:'极简',B:'摄影',C:'玻璃',D:'科技',E:'文艺',F:'综合'};
const modes=Object.keys(names);
const sections=[['home','首页'],['life','生活手记'],['tech','技术笔记'],['album','相册'],['board','留言板']];
let mode,slide=0,collapsed=false,unlocked=false,playing=false,timer,context,loop;
const likes=new Set(),notes={board:['路过这里，最喜欢湖边的那张小木屋。']};
const brand=()=>button('about',logo+'<strong>山外手记</strong>'+(mode==='D'?'<small>.log</small>':''),'brand','关于山外手记');
const wave=`<span class="wave">${[8,15,21,12,6].map((n,i)=>`<i style="height:${n}px;animation-delay:-${i*.25}s"></i>`).join('')}</span>`;
function header(){return `<header><div class="wrap bar">${brand()}<nav>${sections.map(([k,l])=>button(k,l,k==='home'?'active':'')).join('')}</nav><div class="tools">${button('search',ic('search',21),'tool','搜索文章')}${button('music',wave,'tool listen','播放或暂停音乐')}${button('menu',ic('menu',21),'tool menu','打开菜单')}</div></div></header>`}
const link=(k,t='查看全部')=>button(k,t+ic('arrow',16),'link');
const tag=p=>`<span class="type">${p.tag}</span>`;
const lock=p=>p.locked&&!unlocked?ic('lock',14):'';
function row(i,style=''){
 const p=stories[i];return button('read:'+i,`<time>${p.date}</time>${tag(p)}<span class="rTitle">${lock(p)}${p.title}</span>${img(p.key,'thumb')}${ic('up')}`,'row '+style);
}
function heading(title,eng,action='all'){return `<div class="sectionTitle"><h2>${title}</h2><span>${eng}</span>${link(action)}</div>`}
function list(indices){return `<div class="list">${indices.map(i=>row(i)).join('')}</div>`}
function minimal(){return `<main class="wrap"><section class="leadA"><div class="copy"><div class="kicker"><b></b>旅行手记 &nbsp; / &nbsp; 意大利</div><h1>在多洛米蒂，<br>等一场晨雾<span>。</span></h1><p>在湖边住了三天。最后一个清晨，<br>云终于落到了水面上。</p>${button('read:0','阅读手记'+ic('arrow',21),'underline')}</div>${button('read:0',img('lake')+'<span>01 &nbsp; / &nbsp; Lago di Braies, Italia</span>','coverA','阅读旅行手记')}</section>${heading('最近更新','LATEST NOTES')}${list([1,2,3,4,5])}</main>`}
function cinematic(){
 const picks=[0,2,3],i=picks[slide],p=stories[i];
 return `<main><section class="cinema">${img(p.key,'background')}<div class="wrap cineText"><div class="kicker"><i></i> 旅行影志 &nbsp;/&nbsp; VOL. 0${3-slide}</div><h1>${['在多洛米蒂，<br>等一场晨雾。','京都，沿着灯亮<br>的方向走。','把傍晚的海，<br>装进口袋。'][slide]}</h1><p>${p.desc}</p>${button('read:'+i,'走进故事'+ic('arrow',21),'lightBtn')}</div><div class="wrap cineBar"><span>${ic('pin')}${p.loc}</span><div class="film">${picks.map((j,k)=>button('slide:'+k,img(stories[j].key),k===slide?'chosen':'','切换至'+stories[j].title)).join('')}</div><small>0${slide+1} <i></i> 03</small>${button('prev',ic('left'),'round','上一张')}${button('next',ic('right'),'round','下一张')}</div></section><section class="wrap after">${heading('旅途之外','MORE NOTES')}${list([1,5,4])}</section></main>`
}
function record(){return `<div class="now"><div>${img('coast')}<small>晚间随听</small><b>潮汐 · Tide</b></div>${button('music',ic(playing?'pause':'play',19),'round audio','播放或暂停潮汐')}</div>`}
function glass(){return `<main class="wrap"><div class="hello"><div><h1>你好，我是林舟<span>。</span></h1><p>走走停停，写旅行，也写代码。</p></div>${button('about','关于我'+ic('up',15),'chip')}</div><section class="bento">
 ${button('read:0',img('boat','background')+`<span class="badge">${ic('pin',15)} 意大利 · 多洛米蒂</span><span class="cCopy"><small>旅行手记 &nbsp; · &nbsp; 06.18</small><strong>在多洛米蒂，等一场晨雾</strong></span><span class="round">${ic('up',22)}</span>`,'tile heroC')}
 <div class="tile player">${record()}<div class="waveform">${Array.from({length:65},(_,i)=>`<i style="height:${5+Math.abs(Math.sin(i*.93)*Math.cos(i*.165))*27}px"></i>`).join('')}</div></div>
 ${button('read:1',`<div class="cCode">${ic('code',23)}</div><span>技术笔记 · 06.12</span><strong>用一台小服务器，<br>安放旅途中的照片</strong><i>${ic('up',23)}</i>`,'tile techC')}
 </section><section class="miniC">${[['kyoto','read:2','京都的傍晚'],['italy','album','光影相册'],['tent','read:4','朋友的夏夜']].map(([k,id,t],i)=>button(id,img(k)+`<span>${ic(['book','photo','lock'][i],17)}${t}</span>`,'tile')).join('')}</section>${heading('最近更新','RECENT')}${list([3,4,5])}</main>`}
// Terrain is drawn once per switch, as an original wiry relief illustration.
function terrain(){
 let paths=''; const points=[];
 const gauss=x=>Math.exp(-x*x);
 for(let j=0;j<=60;j++){
  let d='';const line=[];
  for(let i=0;i<=152;i++){
   const x=i*5, a=x-260-2.8*j,b=x-525+.7*j;
   const ridge=(165*gauss(a/96)*gauss((j-23)/20)+99*gauss(b/85)*gauss((j-32)/23)+46*gauss((x-180)/77)*gauss((j-29)/19));
   const z=ridge*(1+.11*Math.sin(x/16+j*.12)+.038*Math.sin(x/6-j*.27)) + 13*Math.sin(x/55+j*.16)+9*Math.cos(x/28-j*.1);
   const y=186+j*3.5-z; const pair=`${x} ${y.toFixed(1)}`; line.push(pair); d+=(i?'L':'M')+pair;
  }
  points.push(line);paths+=`<path d="${d}V480H0Z" fill="#08151b" stroke="url(#wire)" stroke-width="1"/>`;
 }
 for(let i=0;i<=152;i+=3)paths+=`<path d="M${points.map(l=>l[i]).join('L')}" fill="none" stroke="#59efcb" opacity=".15"/>`;
 return `<svg class="relief" aria-hidden="true" viewBox="0 0 760 470"><defs><linearGradient id="wire"><stop stop-color="#0b2229"/><stop offset=".42" stop-color="#71ffcb"/><stop offset=".75" stop-color="#40bada"/><stop offset="1" stop-color="#071b28"/></linearGradient></defs>${paths}</svg>`;
}
function tech(){return `<main class="wrap"><div class="system"><span><b></b> FIELD LOG &nbsp; / &nbsp; 林舟的个人站</span><small>ONLINE &nbsp; · &nbsp; SYS. 01</small></div><section class="terminal"><div class="plot">${terrain()}<span>▲ &nbsp; 46°41′ N &nbsp; 12°05′ E</span><i>+</i><i>+</i></div><div class="copy"><div class="kicker">// &nbsp; 技术笔记 &nbsp; · &nbsp; NOTE_06</div><h1>把旅途的照片，<br>存回<span>自己的家。</span></h1><p>用一台小服务器，搭建一套从手机自动上传<br>到异地备份的私人相册。</p>${button('read:1','读取笔记'+ic('arrow',20),'neon')}</div></section><div class="logHead"><h2><span>_</span> 最新日志</h2><div>${['全部','技术','旅行','生活'].map((k,i)=>button('filter:'+i,k,i?'':'on')).join('')}</div></div><div id="logs">${list([0,1,2,3,4,5])}</div></main>`}
function journal(){return `<main class="wrap"><section class="paperHero"><div class="copy"><div class="tripline">Travel diary &amp; little things</div><h1>你好呀，我是<span>林舟</span>。</h1><p>喜欢在山里等天亮，也喜欢深夜敲代码。<br>这里收着一路的风景，和一些平常日子。</p>${button('about','多了解我一点'+ic('arrow'),'underline')}</div><div class="collage"><div class="tape"></div>${button('read:2',img('kyoto')+'<span>Kyoto, Japan</span>','polaroid behind')}${button('read:0',img('italy')+'<span>Lago di Braies · 06/18</span>','polaroid above')}<div class="stamp"><small>POST CARD</small>${logo}<small>DOLOMITI</small></div><svg class="flight" viewBox="0 0 180 100" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 73C42 84 96 57 70 40S52 107 148 38" stroke-dasharray="5 5"/><path d="m139 28 37-17-13 36-8-13-16-6 37-17-21 23-3 10 7-5"/></svg></div></section><section class="paperList"><div class="sectionTitle"><h2>最近几页</h2><div class="dotted"></div>${link('all','翻看往期')}</div>${[0,1,2,3].map(i=>{const p=stories[i];return button('read:'+i,`${img(i===0?'lake':p.key)}<span><small>${p.date} &nbsp; / &nbsp; ${p.tag}${p.tag==='技术'?'笔记':'手记'}</small><strong>${p.title}</strong><span>${p.desc}</span></span>${ic('arrow',22)}`,'paperRow')}).join('')}</section></main>`}
function hybrid(){return `<main class="wrap"><div class="banner"><div><span class="dot"></span> 林舟的个人杂志 &nbsp; / &nbsp; 旅行、技术与日常</div><small>THE FIELD JOURNAL &nbsp; — &nbsp; VOL. 06</small></div><section class="spread">${button('read:0',`${img('lake','background')}<span class="issue">本期封面 &nbsp; / &nbsp; 01</span><span class="magcopy"><small>${ic('pin',15)} 意大利 · 布莱埃斯湖</small><strong>在多洛米蒂，<br>等一场晨雾。</strong><span>阅读手记 ${ic('arrow',20)}</span></span>`,'mainF')}<aside><div class="sectionTitle"><h2>最近更新</h2>${link('all','全部')}</div>${[1,2,3].map(i=>{let p=stories[i];return button('read:'+i,`<div><small><b>${p.tag}</b> &nbsp; / &nbsp; ${p.date}</small><strong>${p.title}</strong></div>${img(p.key)}`,'feed')}).join('')}<div class="strip">${record()}</div></aside></section><div class="sectionTitle"><h2>光影相册</h2><span>PHOTO ROLL</span>${link('album','打开相册')}</div><div class="roll">${[2,5,7,3].map(i=>button('pic:'+i,img(album[i][0]),'',album[i][1])).join('')}</div>${heading('更多手记','NOTES')}${list([4,5])}</main>`}
function drawPicker(){picker.classList.toggle('small',collapsed);picker.innerHTML=collapsed?button('collapse',ic('grid',19),'','显示风格切换栏'):`<span>首页方案</span>`+modes.map(k=>button('mode:'+k,`${k}<em>${names[k]}</em>`,mode===k?'selected':'',k+' '+names[k])).join('')+button('collapse',ic('eye',19),'min','收起切换栏');picker.querySelector('.selected')?.setAttribute('aria-current','true')}
function draw(reset=true){
 mode=modes.includes(location.hash.slice(1))?location.hash.slice(1):'A';
 if(panel.open)panel.close();
 document.body.className=mode+(playing?' sounding':'');document.title=mode+' · '+names[mode]+' | 山外手记';
 site.innerHTML=header()+({A:minimal,B:cinematic,C:glass,D:tech,E:journal,F:hybrid}[mode])()+`<footer class="wrap"><span>© 林舟 · 山外手记</span>${button('board','写一条留言 '+ic('up',14))}${button('about','关于本站')}</footer>`;
 drawPicker();if(reset)window.scrollTo(0,0);
}
let searchState=null;
panel.addEventListener('close',()=>{searchState=null});
function modal(title,content){panel.innerHTML=`<div class="panelHead">${searchState?button('backSearch',ic('left',16)+'搜索结果','backSearch'):''}<b>${title}</b>${button('close',ic('close',21),'tool','关闭')}</div><div class="inside">${content}</div>`;if(!panel.open)panel.showModal();panel.scrollTop=0}
function results(indices){return indices.map(i=>{const p=stories[i];return button('read:'+i,`${img(p.key)}<span><small>${p.date} / ${p.tag}</small><strong>${lock(p)}${p.title}</strong></span>${ic('right')}`,'result')}).join('')||'<p>没有找到，试试「照片」或「京都」。</p>'}
function feedback(key){return `<form id="note" data-key="${key}"><input required maxlength="140" aria-label="留言内容" placeholder="${key==='board'?'给林舟留言':'写下评论'}…"><button>发送</button></form><small>仅供体验，本页互动刷新后会清空。</small><div id="replies">${(notes[key]||[]).map(t=>'<p>'+esc(t)+'</p>').join('')}</div>`}
function read(i){const p=stories[i];
 if(panel.open&&$('#query'))searchState={value:$('#query').value,scroll:panel.scrollTop};
 if(p.locked&&!unlocked){modal('加密手记',`<h2>${p.title}</h2><p>此篇仅与朋友分享。演示密码：<b>0618</b></p><form id="password"><input required type="password" placeholder="输入演示密码" aria-label="访问密码"><button>查看</button></form><p id="err" role="alert"></p><small>这是界面示例，不提供真实加密保护。</small>`);return}
 modal(p.tag+(p.tag==='技术'?'笔记':'手记'),`<article><small>${p.loc} &nbsp; / &nbsp; ${p.date}</small><h2>${p.title}</h2>${img(p.key)}${p.body.map((s,j)=>`<p>${s}</p>`+(j===1&&p.extra?img(p.extra):'')).join('')}${i===3?record():''}</article><div class="social">${button('like:'+i,ic('heart')+(p.num+Number(likes.has(i))),likes.has(i)?'red':'','点赞或取消点赞')}<span>${ic('chat')} 评论</span></div>${feedback(i)}`);
}
function notify(s){$('#status').textContent=s;$('#status').classList.add('visible');clearTimeout(timer);timer=setTimeout(()=>$('#status').classList.remove('visible'),2200)}
// A short, original looping arpeggio, scheduled only after a user gesture.
function music(){
 if(playing){clearInterval(loop);context.close();playing=false}
 else {
  if(!window.AudioContext){notify('此浏览器不支持音频合成');return}
  context=new AudioContext();context.resume();playing=true;let tick=0;
  const play=()=>{const chords=[[50,57,62,66,69,76,73,69],[47,54,59,62,66,73,69,66],[43,50,57,59,62,69,66,62],[45,52,57,62,64,71,69,64]];
   const note=chords[Math.floor(tick/8)%4][tick%8];tick++;const osc=context.createOscillator(),g=context.createGain(),t=context.currentTime;osc.frequency.value=440*Math.pow(2,(note-69)/12);g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.075,t+.05);g.gain.exponentialRampToValueAtTime(.0001,t+2.6);osc.connect(g).connect(context.destination);osc.start(t);osc.stop(t+2.65)};
  play();loop=setInterval(play,380);
 }
 document.body.classList.toggle('sounding',playing);document.querySelectorAll('.audio').forEach(el=>el.innerHTML=ic(playing?'pause':'play',19));notify(playing?'正在播放 · 潮汐':'已暂停 · 潮汐');
}
function action(id){const [k,arg]=id.split(':'),i=Number(arg);const indices=stories.map((_,n)=>n);
 switch(k){
  case 'mode': if(mode!==arg)location.hash=arg;else window.scrollTo(0,0);break;
  case 'collapse':collapsed=!collapsed;drawPicker();break;
  case 'home':panel.close();window.scrollTo({top:0,behavior:'smooth'});break;
  case 'close':panel.close();break;
  case 'menu':modal('山外手记',sections.map(([a,b])=>button(a,b+ic('right'),'mobileNav')).join('')+button('about','关于我'+ic('right'),'mobileNav'));break;
  case 'tech':case 'life':case 'all':modal({tech:'技术笔记',life:'生活手记',all:'全部手记'}[k],results(indices.filter(n=>k==='all'||(stories[n].tag==='技术')===(k==='tech'))));break;
  case 'about':modal('关于我',`<article><h2>你好，我是林舟。</h2>${img('sun')}<p>我喜欢山里的清晨，也爱把电脑前折腾过的事写下来。这本手记里，一半是路上遇见的风景，一半是亲手做过的实验。</p><p>「山外手记」为首页设计样稿，人名、文章、日期和互动数据均为示例。摄影素材来自 Unsplash，旋律由浏览器合成。</p></article>${link('board','去留言')}`);break;
  case 'backSearch':{
   const state=searchState;searchState=null;action('search');const input=$('#query');input.value=state.value;input.dispatchEvent(new Event('input'));panel.scrollTop=state.scroll;break;
  }
  case 'search':modal('搜索手记',`<input type="search" id="query" placeholder="搜索标题、地点或分类" aria-label="搜索关键词"><div id="results">${results(indices)}</div>`);$('#query').focus();$('#query').oninput=e=>$('#results').innerHTML=results(indices.filter(n=>[stories[n].title,stories[n].loc,stories[n].tag].join('').toLowerCase().includes(e.target.value.trim().toLowerCase())));break;
  case 'board':modal('留言板','<h2>见字如面。</h2><p>有什么想和我分享的？</p>'+feedback('board'));break;
  case 'album':modal('光影相册',`<div class="album">${album.map(([key,t],n)=>button('pic:'+n,img(key)+t)).join('')}</div>`);break;
  case 'pic':modal(album[i][1],img(album[i][0],'big')+`<div class="picNav">${button('pic:'+((i+album.length-1)%album.length),'上一张')}${button('album','返回相册')}${button('pic:'+((i+1)%album.length),'下一张')}</div>`);break;
  case 'read':read(i);break;
  case 'like':likes.has(i)?likes.delete(i):likes.add(i);$('#panel .social button').innerHTML=ic('heart')+(stories[i].num+Number(likes.has(i)));$('#panel .social button').classList.toggle('red',likes.has(i));break;
  case 'music':music();break;
  case 'prev':case 'next':case 'slide':slide=k==='slide'?i:(slide+(k==='prev'?2:1))%3;draw(false);break;
  case 'filter':document.querySelectorAll('.logHead button').forEach((el,n)=>el.classList.toggle('on',i===n));$('#logs').innerHTML=list(indices.filter(n=>!i||stories[n].tag===['','技术','旅行','生活'][i]));break;
 }
}
document.addEventListener('click',e=>{const el=e.target.closest('[data-action]');if(el)action(el.dataset.action);else if(e.target===panel){const r=panel.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)panel.close()}});
panel.addEventListener('submit',e=>{e.preventDefault();const f=e.target,input=f.querySelector('input');if(f.id==='password'){if(input.value==='0618'){unlocked=true;read(4)}else $('#err').textContent='密码不正确，请再试一次。'}else if(input.value.trim()){const key=f.dataset.key;(notes[key]??=[]).unshift(input.value.trim());const p=document.createElement('p');p.textContent=input.value.trim();$('#replies').prepend(p);input.value=''}});
document.addEventListener('keydown',e=>{if(!panel.open&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&modes.includes(e.key.toUpperCase()))action('mode:'+e.key.toUpperCase())});
window.addEventListener('hashchange',()=>draw());draw();
