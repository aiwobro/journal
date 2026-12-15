'use strict';
const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
/*COMMON*/
const site=$('#site'), header=$('#header'), panel=$('#panel');
Object.assign(strokes, {
  system:'M2 4h20v13H2zM12 17v4M8 21h8',
  light:'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 1v2M12 21v2M1 12h2m18 0h2M4 4l1.4 1.4M18.6 18.6 20 20M4 20l1.4-1.4M18.6 5.4 20 4',
  dark:'M21 14A9 9 0 0 1 10 3a9.5 9.5 0 1 0 11 11z',
  copy:'M9 9h12v12H9zM15 6V3H3v12h3',check:'M4 12l5 5L20 6',
  share:'M5 12H3v9h18v-9h-2M12 16V2M7 7l5-5 5 5',
  back:'M21 12H3m7-7-7 7 7 7',chev:'M6 9l6 6 6-6',
});
const slugs=['braies','photo-backup','kyoto','tide','camp','webp'];
const postId=i=>'post/'+slugs[i];
const link=(route,content,cls='')=>`<a class="${cls}" href="#/${route}">${content}</a>`;
const navItems=[['','首页'],['life','生活手记'],['tech','技术笔记'],['album','光影相册'],['board','留言板']];
const themes={system:'跟随系统',light:'浅色',dark:'深色'};
const media=matchMedia('(prefers-reduced-motion: reduce)');
const brand=link('',logo+'<span>山外手记</span>','brand');
const wave='<span class="wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>';
const favorite=new Set(), replies={board:['好喜欢那张晨雾里的小木屋。下次见面，一起去看海吧！']};
const drafts={};
let unlocked=false, playing=false, current='', post=-1, slide=0, cycling=!media.matches, autoTimer, tipTimer;
const covers=[
  {key:'lake',place:'意大利 · 布莱埃斯湖',caption:'Lago di Braies',photo:0},
  {key:'kyoto',place:'日本 · 京都',caption:'Kyoto',post:2,title:'京都，沿着灯亮<br>的方向走。'},
  {key:'sun',place:'苏格兰 · 天空岛',caption:'Isle of Skye',photo:7},
  {key:'boat',place:'意大利 · 多洛米蒂',caption:'Dolomiti',post:0,title:'在多洛米蒂，<br>等一场晨雾。'}
];
const numeral=n=>String(n).padStart(2,'0');
function notify(msg){
  const el=$('#status');el.textContent=msg;el.classList.add('show');
  clearTimeout(tipTimer);tipTimer=setTimeout(()=>el.classList.remove('show'),2300);
}
function modal(title,html,cls=''){
  panel.className=cls;
  panel.innerHTML=`<div class="panelHead"><b id="panelTitle">${title}</b>${button('close',ic('close',21),'icon','关闭')}</div>${html}`;
  if(!panel.open)panel.showModal();
  panel.scrollTop=0;
}
function nav(){
  const category=post<0?current:stories[post].tag==='技术'?'tech':'life';
  return navItems.map(([k,t])=>link(k,t,category===k?'active':'')).join('');
}
function drawHeader(){
  const theme=document.documentElement.dataset.theme||'system';
  header.innerHTML=`<div class="bar frame">${brand}<nav>${nav()}</nav>
   <div class="controls">${button('search',ic('search',20),'icon','搜索手记')}
   ${button('music',wave,'icon listen','播放或暂停音乐')}
   <div class="choose"><button type="button" data-action="theme" class="icon" aria-expanded="false" aria-label="主题：${themes[theme]}" title="主题：${themes[theme]}">${ic(theme,20)}</button>
   <div class="appearance" hidden>${Object.entries(themes).map(([k,name])=>button('set:'+k,ic(k)+name+(k===theme?ic('check',15):''))).join('')}</div></div>
   ${button('menu',ic('menu',20),'icon menu','打开导航')}</div></div><div class="progress"></div>`;
}
function displayTheme(k){
  if(k==='system')delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme=k;
  try{localStorage.setItem('shanwai.theme',k)}catch{}
  drawHeader();scrolled();$('[data-action=theme]').focus({preventScroll:true});
  notify('外观 · '+themes[k]);
}
function hideTheme(){
  $('.appearance').hidden=true;
  $('[data-action=theme]').setAttribute('aria-expanded','false');
}
function intro(){
  const c=covers[slide],story=stories[c.post];
  const open=story?link(postId(c.post),'阅读手记'+ic('arrow',21),'pill'):
    button('explore','翻开手记'+ic('down',19),'pill')+button('pic:'+c.photo,ic('photo',21),'circle','查看摄影原图');
  return `${img(c.key,'scene',c.place)}<div class="caption frame">
    <div class="eyebrow"><i></i>${story?'精选游记':'林舟的影像随笔'}<span>${story?'TRAVEL NOTES':'FIELD NOTES'}</span></div>
    <h1 class="${story?'selected':''}">${c.title||'山川湖海，<br>皆是生活。'}</h1>
    <p>${story?story.desc:'记录走过的路，也记录思考过的问题。'}</p>
    <div class="actions">${open}</div></div>
    <div class="place">${ic('pin',17)}${c.place}<em>${c.caption}</em></div>`;
}
function cover(){
  return `<section id="cover" aria-label="摄影与精选手记" aria-roledescription="轮播">
   <div id="intro">${intro()}</div>
   <div class="frame film">
    ${button('explore',ic('chev',25),'scrollDown','向下浏览')}
    <div class="thumbnails">${covers.map((c,i)=>button('slide:'+i,img(c.key),'',c.place+(c.post===undefined?' · 摄影':' · 游记'))).join('')}</div>
    <div class="paging">${button('cycle','','icon','切换自动轮播')}<span id="count"></span>
    ${button('prev',ic('left',17),'circle','上一张')}${button('next',ic('right',17),'circle','下一张')}</div>
   </div></section>`;
}
function schedule(){
  clearTimeout(autoTimer);
  if(!$('#cover'))return;
  const toggle=$('[data-action=cycle]');
  toggle.title=cycling?'暂停轮播':'自动轮播';toggle.setAttribute('aria-label',toggle.title);
  toggle.innerHTML=ic(cycling?'pause':'play',15);
  if(cycling&&!document.hidden)autoTimer=setTimeout(()=>{
    if(scrollY<40&&!panel.open&&$('.appearance').hidden&&!$('#cover').contains(document.activeElement))changeSlide(slide+1,false);
    else schedule();
  },12000);
}
function changeSlide(i,manual=true){
  if(manual)cycling=false;
  slide=(i+covers.length)%covers.length;
  $('#intro').innerHTML=intro();
  $('#count').innerHTML=`${numeral(slide+1)} <i></i> ${numeral(covers.length)}`;
  all('.thumbnails button').forEach((b,n)=>b.setAttribute('aria-current',String(n===slide)));
  schedule();
}
function player(){
  return `<div class="player card"><div>${img('coast','','潮汐')}<div><small>此刻在听</small><b>潮汐 <em>Tide</em></b></div>${button('music',ic(playing?'pause':'play',18),'play','播放或暂停潮汐')}</div>
   <div class="spectrum" aria-hidden="true">${Array.from({length:68},(_,i)=>`<i style="height:${Math.round(4+Math.abs(Math.cos(i*.15)*Math.sin(i*1.42))*25)}px;animation-delay:-${i%9*.12}s"></i>`).join('')}</div></div>`;
}
function rows(ids){
  return ids.map(i=>{const p=stories[i];return link(postId(i),`<time>${p.date}</time><span>${p.tag}</span><strong>${p.locked&&!unlocked?ic('lock',14):''}${p.title}</strong>${img(p.key)}${ic('up',17)}`,'row')}).join('')||'<p>还没有找到手记，试试「京都」或「照片」。</p>';
}
function home(){
  const cards=[['kyoto',postId(2),'京都薄暮','book'],['italy','album','光影相册','photo'],['tent',postId(4),'朋友的夏夜','lock']];
  return `${cover()}<div class="glow"><div class="wrap" id="discover">
   <div class="hello"><div><h2>你好，我是<span>林舟</span>。</h2><p>在山里等天亮，在书桌前写代码。</p></div>${link('about','关于我 '+ic('up',15),'soft')}</div>
   <section class="bento" aria-label="精选内容">
    ${link(postId(0),`${img('boat')}<small>${ic('pin',15)}多洛米蒂</small><div><span>旅行手记 &nbsp; / &nbsp; 06.18</span><strong>${stories[0].title}</strong></div><i>${ic('up',22)}</i>`,'card lead')}
    ${player()}
    ${link(postId(1),`<i>${ic('code',22)}</i><span>技术笔记 &nbsp; / &nbsp; 06.12</span><strong>用一台小服务器，<br>安放旅途中的照片</strong>${ic('up',21)}`,'card techCard')}
   </section>
   <div class="mini">${cards.map(([k,path,t,icon])=>link(path,img(k)+`<span>${ic(icon,16)}${t}</span>`,'card')).join('')}</div>
   <div class="section"><h2>最近更新</h2>${link('notes','全部手记 '+ic('arrow',16))}</div>
   ${rows([0,1,2,3,4,5])}</div></div>`;
}
function gallery(){
  return `<div class="wrap sub"><h1>光影相册</h1><p>路上，停下来按快门的瞬间。</p><div class="gallery">${album.map(([key,title],i)=>button('pic:'+i,img(key)+`<span>${title}</span>`)).join('')}</div></div>`;
}
let picture=0;
function photoAt(i){
  picture=(i+album.length)%album.length;
  const [key,title]=album[picture];
  modal(title,img(key,'large',title)+`<div class="picNav">${button('pic:'+(picture-1),ic('left'),'circle','上一张照片')}<span>${picture+1} / ${album.length}</span>${button('pic:'+(picture+1),ic('right'),'circle','下一张照片')}</div>`,'viewer');
}
function search(text=''){
  modal('搜索手记',`<input type="search" aria-label="搜索手记" placeholder="标题、地点或分类" id="q"><div id="matches"></div>`);
  const input=$('#q');input.value=text;
  input.oninput=()=>{
    const q=input.value.trim().toLowerCase();
    $('#matches').innerHTML=rows(stories.flatMap((p,i)=>[p.title,p.tag,p.loc].join(' ').toLowerCase().includes(q)?[i]:[]));
  };
  input.oninput();input.focus();
}
function notesPage(){
  const title={life:'生活手记',tech:'技术笔记',notes:'全部手记'}[current];
  const ids=stories.flatMap((p,i)=>current==='notes'||(p.tag==='技术')===(current==='tech')?[i]:[]);
  return `<div class="wrap sub"><h1>${title}</h1><p>${current==='tech'?'亲手做过的实验，踩过的坑，和最后的解法。':'写下旅途中的见闻，也收下平常的一天。'}</p>${rows(ids)}</div>`;
}
function feedback(key){
  return `<section class="feedback"><form id="reply" data-key="${key}"><textarea required maxlength="320" rows="3" placeholder="${key==='board'?'想和林舟说点什么？':'写下你的评论…'}" aria-label="${key==='board'?'留言':'评论'}">${esc(drafts[key]||'')}</textarea><div><small>仅在当前页面预览，刷新后清空。</small><button class="solid">${key==='board'?'预览留言':'预览评论'}</button></div></form>
    <div id="comments">${(replies[key]||[]).map(t=>`<p>${esc(t)}</p>`).join('')}</div></section>`;
}
function board(){return `<div class="narrow sub"><h1>留言板</h1><p>见字如面。欢迎留下一句话，或是下一个值得去的地方。</p>${feedback('board')}</div>`}
function about(){return `<div class="narrow sub"><h1>你好，我是林舟。</h1><p>我喜欢山里的清晨，也爱把电脑前折腾过的事写下来。</p>${img('sun','portrait','山谷日出')}<p>这本手记，一半是路上遇见的风景，一半是亲手做过的实验。</p><p>「山外手记」为个人网站 V2 预览。作者、文章、互动均为示例；照片来自 Unsplash，曲子由浏览器合成。</p>${link('board','去留言 '+ic('arrow'),'soft')}</div>`}
const examples={
  1:{heads:['同步之外','三份照片，各司其职','别忘了试一次恢复'],code:'sha256sum original.jpg restored.jpg',hint:'同一张照片，恢复前后的两行校验值应该一致。'},
  5:{heads:['从一张原片开始','按显示宽度交付','回到手机上验收'],code:'<img src="lake-800.webp"\n     srcset="lake-400.webp 400w, lake-800.webp 800w"\n     sizes="(max-width: 440px) 90vw, 720px"\n     alt="湖边的木屋">',hint:'让浏览器根据屏幕和显示尺寸选择图片。'}
};
function technical(i){
  const p=stories[i],ex=examples[i];
  return `<div class="techPage wrap"><div class="techIntro"><small>技术笔记 &nbsp; / &nbsp; ${p.loc}</small><h1>${p.title}</h1><p>林舟 &nbsp;·&nbsp; 2026.${p.date} &nbsp;·&nbsp; 约 2 分钟</p></div>
    <div class="columns"><aside class="toc"><strong>文章目录</strong>${ex.heads.map((t,j)=>button('jump:'+j,numeral(j+1)+' &nbsp; '+t)).join('')}</aside>
    <div class="prose">${ex.heads.map((t,j)=>`<h2 id="sec${j}">${t}</h2><p>${p.body[j]}</p>`+(j===1?`<div class="code"><div>${i===1?'Bash':'HTML'}${button('copy',ic('copy',15)+' 复制代码')}</div><pre><code>${esc(ex.code)}</code></pre></div><small>${ex.hint}</small>`:'')).join('')}${interaction(i)}</div></div></div>`;
}
function interaction(i){
  return `<div class="social">${button('like',ic('heart',19)+' '+(stories[i].num+Number(favorite.has(i))),favorite.has(i)?'liked':'','点赞或取消点赞')}${button('comment',ic('chat')+' 评论')}${button('share',ic('share')+' 分享')}</div>${feedback(i)}
   <div class="further"><small>继续阅读</small>${link(postId((i+1)%stories.length),stories[(i+1)%stories.length].title+ic('arrow'))}</div>`;
}
function reading(i){
  const p=stories[i];
  if(p.locked&&!unlocked)return `<div class="narrow sub lock">${ic('lock',30)}<h1>${p.title}</h1><p>朋友专享 · 界面演示，密码为 0618，不提供真实加密。</p><form id="gate"><input type="password" placeholder="访问密码" aria-label="访问密码" required><button class="solid">阅读手记</button></form><p id="err" role="alert"></p></div>`;
  if(examples[i])return technical(i);
  const photo=i===0?2:album.findIndex(([k])=>k===p.key);
  return `<article><div class="storyHead">${img(p.key,'scene',p.loc)}<div class="narrow"><div class="eyebrow">${ic('pin',16)} ${p.loc}</div><h1>${p.title}</h1><p>林舟 &nbsp; · &nbsp; 2026.${p.date} &nbsp; · &nbsp; ${p.tag}手记</p></div></div>
   <div class="prose narrow">${i===3?player():`<div class="soundtrack">${button('music',ic(playing?'pause':'play',15),'play','播放或暂停文章配乐')}<span>配乐 &nbsp; / &nbsp; 潮汐</span>${wave}</div>`}
   ${p.body.map((v,j)=>`<p>${v}</p>`+(j===0&&photo>=0?`<figure>${button('pic:'+photo,img(album[photo][0]),'',album[photo][1])}<figcaption>${album[photo][1]}</figcaption></figure>`:'')).join('')}
   ${interaction(i)}</div></article>`;
}
// Only the main view changes during navigation. The player and history live outside it.
const pages={'':home,album:gallery,board,about,tech:notesPage,life:notesPage,notes:notesPage};
const positions=new Map();
history.scrollRestoration='manual';
let key=history.state?.pageKey||1, serial=key;
if(!history.state?.pageKey)history.replaceState({pageKey:key},'');
function savePosition(){
  positions.set(key,{top:scrollY,slide,query:panel.open?$('#q')?.value:undefined,offset:panel.scrollTop});
}
function render(state){
  clearTimeout(autoTimer);
  if(panel.open)panel.close();
  const path=location.hash.slice(2);
  post=slugs.findIndex((_,i)=>path===postId(i));
  current=Object.hasOwn(pages,path)||post>=0?path:'';
  if(!current)slide=state?.slide??0;
  document.body.classList.toggle('home',!current);
  document.body.classList.toggle('reading',post>=0);
  drawHeader();
  const readerNav=`<div class="readerNav frame">${button('back',ic('back',19)+' 返回')}${button('share',ic('share',18)+' 分享')}</div>`;
  site.innerHTML=post>=0?readerNav+reading(post):pages[current]();
  if(!current)changeSlide(slide,false);
  $('footer').innerHTML=`<div class="wrap">${brand}<span>© 2026 林舟</span>${link('about','关于我')}${button('top','回到顶部 '+ic('up',14))}</div>`;
  document.title=(post>=0?stories[post].title:current?$('h1').textContent:'林舟的影像随笔')+' · 山外手记';
  site.focus({preventScroll:true});
  window.scrollTo(0,state?.top||0);scrolled();
  if(state?.query!==undefined){search(state.query);panel.scrollTop=state.offset}
}
function go(hash){
  if(hash===location.hash||(!current&&hash==='#/')){panel.close();window.scrollTo(0,0);return}
  savePosition();key=++serial;
  history.pushState({pageKey:key,internal:true},'',hash);
  render();
}
window.addEventListener('popstate',e=>{
  savePosition();key=e.state?.pageKey||++serial;
  if(!e.state?.pageKey)history.replaceState({pageKey:key},'');
  render(positions.get(key));
});
function scrolled(){
  header.classList.toggle('transparent',!current&&scrollY<60);
  document.body.classList.toggle('onCover',!current&&scrollY<innerHeight/2);
  if(post>=0){
    const max=Math.max(1,document.documentElement.scrollHeight-innerHeight);
    $('.progress').style.transform=`scaleX(${Math.min(1,scrollY/max)})`;
    const j=all('.prose h2').findLastIndex(el=>el.getBoundingClientRect().top<150);
    all('.toc button').forEach((el,i)=>el.classList.toggle('on',i===Math.max(0,j)));
  }
}
window.addEventListener('scroll',scrolled,{passive:true});
document.addEventListener('visibilitychange',schedule);
media.addEventListener('change',()=>{if(media.matches){cycling=false;schedule()}});
// Original looping melody. Suspend rather than recreate the context when paused.
let audio;
async function toggleSound(){
  try{
    if(!audio){
      audio=new AudioContext();
      const sequence=[50,57,62,66,69,76,73,69,47,54,59,62,66,73,69,66,43,50,57,59,62,69,66,62,45,52,57,62,64,71,69,64];
      const rate=22050,beat=rate*.42,buffer=audio.createBuffer(1,beat*sequence.length,rate),track=buffer.getChannelData(0);
      sequence.forEach((pitch,i)=>{
        const freq=440*2**((pitch-69)/12);
        for(let j=0;j<rate*2.5;j++){
          const time=j/rate,phase=2*Math.PI*freq*time;
          track[(i*beat+j)%track.length]+=.08*(1-Math.exp(-time*50))*Math.exp(-time*2.8)*(Math.sin(phase)+.2*Math.sin(phase*2));
        }
      });
      const src=audio.createBufferSource();src.buffer=buffer;src.loop=true;src.connect(audio.destination);src.start();
    }
    if(playing)await audio.suspend();else await audio.resume();
    playing=audio.state==='running';
    document.body.classList.toggle('playing',playing);
    all('.play').forEach(b=>b.innerHTML=ic(playing?'pause':'play',17));
    const dock=$('#listening');dock.hidden=!playing;
    dock.innerHTML=button('music',wave+'潮汐'+ic('pause',15),'','暂停潮汐');
  }catch{notify('浏览器暂不支持播放')}
}
async function copyText(value,label){
  try{await navigator.clipboard.writeText(value);notify(label+'已复制')}
  catch{modal('复制'+label,`<textarea readonly aria-label="${label}">${esc(value)}</textarea>`);$('dialog textarea').select()}
}
function act(id){
  const [action,value]=id.split(':'),i=Number(value);
  switch(action){
    case 'close':panel.close();break;
    case 'menu':modal('山外手记',`<nav>${nav()}${link('about','关于我')}</nav>`);break;
    case 'search':search();break;
    case 'theme':$('.appearance').hidden=!$('.appearance').hidden;$('[data-action=theme]').setAttribute('aria-expanded',String(!$('.appearance').hidden));break;
    case 'set':displayTheme(value);break;
    case 'music':toggleSound();break;
    case 'prev':changeSlide(slide-1);break;
    case 'next':changeSlide(slide+1);break;
    case 'slide':changeSlide(i);break;
    case 'cycle':cycling=!cycling;if(cycling)document.activeElement.blur();schedule();break;
    case 'explore':$('#discover').scrollIntoView({behavior:media.matches?'instant':'smooth'});break;
    case 'top':window.scrollTo({top:0,behavior:media.matches?'instant':'smooth'});break;
    case 'pic':photoAt(i);break;
    case 'back':if(history.state?.internal)history.back();else go('#/');break;
    case 'copy':copyText(examples[post].code,'代码');break;
    case 'share':
      if(location.protocol==='file:')modal('分享手记',`<p>离线预览请将 HTML 文件一起发送。打开文件后在地址末尾添加以下定位符，即可直达文章。</p><input readonly value="#/${postId(post)}" aria-label="文章定位符">`);
      else copyText(location.href,'文章链接');break;
    case 'comment':$('#reply textarea').focus();break;
    case 'jump':$('#sec'+i).scrollIntoView();break;
    case 'like':{
      if(favorite.has(post))favorite.delete(post);else favorite.add(post);
      const el=$('[data-action=like]');el.classList.toggle('liked',favorite.has(post));
      el.innerHTML=ic('heart',19)+' '+(stories[post].num+Number(favorite.has(post)));break;
    }
  }
}
document.addEventListener('click',e=>{
  if(!e.target.closest('.choose'))hideTheme();
  if(e.target===panel){const r=panel.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)panel.close()}
  const a=e.target.closest('a[href^="#/"]');
  if(a&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey){e.preventDefault();go(a.getAttribute('href'));return}
  const b=e.target.closest('[data-action]');if(b)act(b.dataset.action);
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!$('.appearance').hidden){hideTheme();$('[data-action=theme]').focus()}
  if(e.altKey||e.ctrlKey||e.metaKey||!['ArrowLeft','ArrowRight'].includes(e.key))return;
  const d=e.key==='ArrowRight'?1:-1;
  if(panel.open){if(panel.classList.contains('viewer'))photoAt(picture+d);return}
  if(!current&&scrollY<innerHeight/2)changeSlide(slide+d);
});
let touch;
document.addEventListener('touchstart',e=>{touch=e.touches.length===1&&e.target.closest('#cover,.viewer')?e.touches[0]:null},{passive:true});
document.addEventListener('touchend',e=>{
  if(!touch)return;
  const dx=touch.clientX-e.changedTouches[0].clientX,dy=touch.clientY-e.changedTouches[0].clientY;touch=null;
  if(Math.abs(dx)<55||Math.abs(dx)<2*Math.abs(dy))return;
  if(panel.open)photoAt(picture+Math.sign(dx));else if(!current)changeSlide(slide+Math.sign(dx));
},{passive:true});
document.addEventListener('input',e=>{if(e.target.closest('#reply'))drafts[$('#reply').dataset.key]=e.target.value});
document.addEventListener('submit',e=>{
  e.preventDefault();const f=e.target;
  if(f.id==='gate'){
    if(f.querySelector('input').value==='0618'){unlocked=true;render()}
    else $('#err').textContent='演示密码不正确，请重试。';
  }else if(f.id==='reply'){
    const k=f.dataset.key,t=f.querySelector('textarea').value.trim();if(!t)return;
    (replies[k]??=[]).unshift(t);delete drafts[k];f.querySelector('textarea').value='';
    const p=document.createElement('p');p.textContent=t;$('#comments').prepend(p);p.scrollIntoView({block:'nearest'});
  }
});
render();
