const strokes={
 search:'M17 17l5 5 M19 11a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
 arrow:'M3 12h18m-7-7 7 7-7 7',up:'M5 19 19 5M5 5h14v14',down:'M12 3v18m-7-7 7 7 7-7',
 left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',menu:'M2 7h20M2 16h20',close:'M5 5l14 14M19 5 5 19',
 pin:'M20 10q0 5-8 12-8-7-8-12a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 play:'M7 4v16l13-8z',pause:'M7 5h3v14H7zM15 5h3v14h-3z',
 lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
 heart:'M12 21 3.8 13C-2 6 7 0 12 7c5-7 14-1 8.2 6Z',
 chat:'M5 18a9 9 0 1 1 6 3q-2.4 0-4-.8L2 22z',code:'M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
 photo:'M2 7h5l2-3h6l2 3h5v13H2zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 music:'M9 17V5l11-2v12M9 17a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0M20 15a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0',
 eye:'M1 12Q12-3 23 12 12 27 1 12M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 book:'M12 6Q8 3 2 5v15q6-2 10 1 4-3 10-1V5q-6-2-10 1v15',
 feather:'M3 22 16 9M8 17C5 10 13 2 22 2L20 9l-6 2h5l-3 4z',
};
const ic=(k,n=18)=>`<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="${['play','pause'].includes(k)?'currentColor':'none'}" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="${strokes[k]}"/></svg>`;
const esc=s=>s.replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
const img=(key,cls='',alt='')=>`<img class="${cls}" src="${photos[key]}" alt="${alt}">`;
const button=(id,label,cls='',tip='')=>`<button type="button" data-action="${id}" class="${cls}" ${tip?`aria-label="${tip}" title="${tip}"`:''}>${label}</button>`;
const logo=`<svg class="mark" viewBox="0 0 50 35" fill="none" aria-hidden="true"><circle cx="33" cy="8" r="5.3" fill="var(--sun)"/><path d="M2 29 19 5l17 24M12 29l9-13m3 13L36 15l12 14" stroke="currentColor" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
const stories=[
 {title:'在多洛米蒂，等一场晨雾',tag:'旅行',date:'06.18',key:'lake',loc:'意大利 · 布莱埃斯湖',num:36,desc:'在湖边住了三天。最后一个清晨，云终于落到了水面上。',body:['五点二十分，木屋还没开门。码头上十几条船挤在一起，船身轻轻撞着木桩。除了这点声音，整座山谷都很安静。','我在同一块石头上坐了三个早晨。第一天是雨，第二天山顶亮得太快。到了第三天，远处那道白线一点点向湖面垂下来。','我把相机放在膝盖上，等雾把对岸的房子藏起来，又看着它慢慢露出来。最后按下快门的时候，手里的咖啡已经凉了。'],extra:'italy'},
 {title:'用一台小服务器，安放旅途中的照片',tag:'技术',date:'06.12',key:'work',loc:'自建服务 · 备份',num:24,desc:'从手机自动上传，到第一次完整恢复，我给自己的相册做了一次演习。',body:['起因是那张差点被我删掉的合影。手机相册有同步，但如果误删也被同步了呢？我想给自己的照片留条退路。','我把流程分成三步：手机回到家后自动上传原片；服务器保留带日期的快照；另存一份到异地。网页展示时只读取缩小的预览图。','最后，拿一份测试相册做了恢复演习。我从备份里抽了三张原图、一段视频，在新目录恢复后核对文件大小和校验值。能找回照片，这套流程才算真正跑通。']},
 {title:'京都，沿着灯亮的方向走',tag:'旅行',date:'06.03',key:'kyoto',loc:'日本 · 京都',num:52,desc:'在八坂塔下收起地图，顺着石板路，慢慢走到天黑。',body:['在傍晚的京都，有一小段时间，天是蓝的，灯是暖的。我靠在巷口等那盏灯亮，没想到先等来一阵很轻的雨。','我没有再看地图。顺着屋檐走下去，路边小店在收摊，远处有人骑车回家。']},
 {title:'把傍晚的海，装进口袋',tag:'生活',date:'05.26',key:'coast',loc:'海边 · 声音日记',num:19,desc:'一段写给海浪的旋律，适合在日落时戴上耳机。',body:['一整天都没有拍到喜欢的照片。回去的路上，想起海水涌上来时有两种节奏，一种急，一种慢。','晚上把它们敲成了几个音符，取名叫《潮汐》。点一下播放，听听这段小小的循环。']},
 {title:'夏夜的营地，和老朋友们',tag:'生活',date:'05.18',key:'tent',loc:'朋友相册',num:12,locked:true,desc:'一册留给同行朋友的夏日纪念。',body:['天刚黑，我们把椅子搬到火边。好久没见的人聊起往事，最后谁也不记得最初的问题是什么。']},
 {title:'给博客照片加一道瘦身工序',tag:'技术',date:'05.09',key:'forest',loc:'图像处理 · WebP',num:21,desc:'原片好好存着，读者不必为它的每一个像素买单。',body:['在手机上第一次打开相册，我才注意到，列表页居然在下载全部原图。','后来我保留原片，另外生成三档尺寸，首页只取需要的宽度。最后关掉缓存，在同一台手机上重试。这次还没走到车站，整页的照片都已经出来了。']}
];
const album=[['lake','湖畔木屋'],['boat','一叶舟'],['italy','向山划去'],['kyoto','京都薄暮'],['forest','穿过树林'],['depth','沿着公路'],['coast','晚潮'],['sun','山野']];
