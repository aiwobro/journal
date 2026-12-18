'use strict'
const photos = {/*IMAGES*/}
const symbols = {
  home: 'M3 3h7v8H3zM14 3h7v5h-7zM3 15h7v6H3zM14 12h7v9h-7z',
  book: 'M12 6Q8 3 2 5v14q5-2 10 1 5-3 10-1V5q-6-2-10 1v14',
  image:
    'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2M3 17l5-5 4 4 4-5 5 5M16 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0',
  music: 'M9 18V6l12-3v12M9 18a3 2.5 0 1 1-6 0 3 2.5 0 0 1 6 0M21 15a3 2.5 0 1 1-6 0 3 2.5 0 0 1 6 0',
  video: 'M4 5h10q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2M16 10l6-4v12l-6-4',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  place: 'M20 10q0 5-8 12Q4 15 4 10a8 8 0 0 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  map: 'M2 6l7-3 6 3 7-3v15l-7 3-6-3-7 3zM9 3v15M15 6v15',
  chat: 'M21 11a9 8 0 0 1-9 8q-2 0-4-.7L3 21l1.4-5.7A9 8 0 1 1 21 11M8 10h8M8 14h5',
  mail: 'M4 4.5h16q2 0 2 2v11q0 2-2 2H4q-2 0-2-2v-11q0-2 2-2M2 7l10 7L22 7',
  folder: 'M2 6q0-2 2-2h6l2 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2z',
  disk: 'M2 14l3-9h14l3 9v5H2zM2 14h20M17 16.5h1M13 16.5h.4',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 6 0 0 1 16 0',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
  pen: 'M4 16 17 3q1-1 2 0l2 2q1 1 0 2L8 20l-5 1zM14 6l4 4',
  write: 'M14 5H5a2 2 0 0 0-2 2v12q0 2 2 2h12q2 0 2-2v-9M9 12 19 2l3 3-10 10-4 1z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1 1M18 18l1 1M5 19l1-1M18 6l1-1',
  moon: 'M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11z',
  bell: 'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0',
  panel: 'M3 4h18v16H3zM9 4v16',
  right: 'M9 6l6 6-6 6',
  down: 'M6 9l6 6 6-6',
  arrow: 'M4 12h16M14 6l6 6-6 6',
  back: 'M20 12H4m6-6-6 6 6 6',
  plus: 'M12 5v14M5 12h14',
  x: 'M6 6l12 12M6 18 18 6',
  focus: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  eye: 'M2 12Q12-4 22 12 12 28 2 12M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3M12 14v2',
  check: 'M4 13l5 5L20 6',
  exit: 'M10 4H4v16h6M9 12h12m-5-5 5 5-5 5',
  globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18M12 3q-8 9 0 18 8-9 0-18',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  sliders: 'M3 7h5m4 0h9M3 17h9m4 0h5M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M16 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  undo: 'M9 5 3 11l6 6M3 11h12q6 0 6 6v2',
  quote: 'M4 7h6v6l-4 5M4 7v6h6m4-6h6v6l-4 5m-2-11v6h6',
}
const $ = (s) => document.querySelector(s)
const app = $('#app'),
  dialog = $('dialog')
const esc = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const icon = (name, n = 19) =>
  `<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${symbols[name]}"/></svg>`
const btn = (action, html, cls = '', title = '') =>
  `<button type="button" data-do="${action}" class="${cls}" ${title ? `title="${title}" aria-label="${title}"` : ''}>${html}</button>`
const tool = (action, symbol, label, cls = '') => btn(action, icon(symbol), 'tool ' + cls, label)
const logo = `<span class="brand"><svg viewBox="0 0 50 35" width="39" fill="none" aria-hidden="true"><circle cx="33" cy="8" r="5.3" fill="#e39c50"/><path d="M2 29 19 5l17 24M12 29l9-13m3 13L36 15l12 14" stroke="currentColor" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"/></svg>山外手记</span>`
const img = (key) => `<img alt="" src="${photos[key]}">`
const nav = [
  ['内容创作', ['book', '手记', 'posts'], ['image', '摄影相册'], ['music', '音乐'], ['video', '视频']],
  ['生活记录', ['clock', '时光'], ['place', '地点'], ['map', '旅程']],
  ['互动管理', ['chat', '评论', 'inbox'], ['mail', '留言', 'inbox']],
  ['资源管理', ['folder', '媒体库', 'gallery'], ['disk', '存储空间', 'storage']],
]
const actions = [
  ['write', '写手记', 'new'],
  ['image', '建相册', 'album'],
  ['video', '发视频', 'video'],
  ['clock', '记时光', 'moment'],
]
const demoText =
  '清早出门的时候，雨刚好停了。沿着山脚那条熟悉的路往上走，两侧的树叶还挂着水珠，风一吹，就像又下了一场小雨。\n\n路上几乎没有人，只有鞋底踩过松针的声音。走到第一个转弯处，远处的山慢慢从雾里露了出来。\n\n我把相机放回包里，在路边坐了一会儿。今天不赶时间。'
const posts = [
  ['雨后，沿着山路慢慢走', 'road', '生活', '10 分钟前', '私密', '草稿', demoText],
  ['在湖边住了三天', 'italy', '旅行', '昨天 21:30', '私密', '草稿', '清晨推开窗，湖面上停着一叶小船。'],
  ['六月的风，吹过海岸线', 'coast', '随笔', '6 月 15 日', '仅链接', '草稿', '人群散去之后，潮水漫过了脚印。'],
  [
    '京都，傍晚六点的街角',
    'kyoto',
    '旅行',
    '今天 09:26',
    '公开',
    '已发布',
    '一盏盏灯亮了起来，巷子也安静下来。',
  ],
  ['把周末留给森林', 'forest', '生活', '6 月 16 日', '密码阅读', '已发布', '午后的光线斜斜穿过树梢。'],
  ['划向群山之间', 'boat', '旅行', '6 月 14 日', '公开', '已发布', '船离岸后，远山在湖面上摇晃起来。'],
  ['夏至前的第一场露营', 'tent', '生活', '6 月 12 日', '私密', '已发布', '那晚，我们在山谷里等星星。'],
].map(([title, photo, category, time, privacy, state, body], id) => ({
  id,
  title,
  photo,
  category,
  time,
  privacy,
  state,
  body,
}))
let view = 'home',
  from = 'home',
  draft,
  tab = '全部',
  query = '',
  privacy = '',
  grid = false,
  focused = false,
  dark = false,
  compact = false
let timer
function say(text) {
  clearTimeout(timer)
  $('#notice').textContent = text
  timer = setTimeout(() => ($('#notice').textContent = ''), 2600)
}
function sheet(title, body) {
  dialog.innerHTML = `<div class="line"><h2 id="sheet-title">${title}</h2>${tool('close', 'x', '关闭')}</div>${body}`
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
}
function navItem([symbol, label, action]) {
  return btn(
    action || 'sample:' + label,
    icon(symbol) + `<span>${label}</span>` + (symbol === 'chat' ? '<em>2</em>' : ''),
    view === action ? 'active' : '',
    label,
  )
}
const menu = () =>
  nav
    .map(
      ([heading, ...items]) => `<section><small>${heading}</small>${items.map(navItem).join('')}</section>`,
    )
    .join('')
function shell(body) {
  return `<aside class="rail">${btn('home', logo, 'logo')}
    <nav>${navItem(['home', '工作台', 'home'])}${menu()}</nav>
    <footer>${btn('login', icon('exit') + '<span>返回登录页</span>', '', '返回登录页')}<small>V7.4.1 · 离线设计稿</small></footer></aside>
    <header class="top">${tool('compact', 'panel', '折叠导航', 'wide')}<b class="wide">${view === 'home' ? '工作台' : '手记管理'}</b>
    ${btn('home', logo, 'mobile')}<span class="spacer"></span>
    ${btn('search', icon('search', 17) + '<span>搜索手记…</span><kbd>⌘ K</kbd>', 'search', '搜索手记')}
    ${tool('theme', dark ? 'sun' : 'moon', '切换外观', 'wide')}${tool('inbox', 'bell', '待处理', 'dot')}
    ${btn('account', '<span class="avatar">岚</span><span class="wide">阿岚</span>' + icon('down', 14), 'account', '我的')}</header>
    <main>${body}</main><nav class="bottom mobile">${[
      ['home', '工作台', 'home'],
      ['book', '作品', 'posts'],
      ['plus', '创作', 'create'],
      ['chat', '互动', 'inbox'],
      ['user', '我的', 'account'],
    ]
      .map(([s, t, a]) => btn(a, icon(s, 21) + t, view === a ? 'active' : '', t))
      .join('')}</nav>`
}
const jump = (label, action) => btn(action, label + icon('right', 14), 'link')
const block = (title, more, body, cls = '') =>
  `<section class="box ${cls}"><div class="line"><h2>${title}</h2>${more}</div>${body}</section>`
const badge = (p) => `<span class="badge ${p.state === '草稿' ? 'amber' : ''}">${p.state}</span>`
const privacyIcon = (p) => icon(p.privacy === '公开' ? 'globe' : 'lock', 14)
const postRow = (p, mode) =>
  btn(
    'edit:' + p.id,
    `${img(p.photo)}<span class="description"><b>${esc(p.title || '无标题手记')}</b>
  <small>${p.category}<i></i>${p.time}${mode === 'list' ? `<span class="access">${privacyIcon(p)}${p.privacy}</span>` : ''}</small></span>
  ${mode === 'draft' ? `<span class="resume">续写 ${icon('arrow', 15)}</span>` : badge(p)}${mode === 'list' ? icon('right', 16) : ''}`,
    'post ' + mode,
  )
const tasks = [
  ['知夏', '评论了《把周末留给森林》', '光落在树上，好像能听见风。'],
  ['小川', '在留言板留下了消息', '很喜欢你拍的那组山景。'],
]
function interactions() {
  return tasks
    .map(([name, where, text], i) =>
      btn(
        'inbox',
        `<span class="avatar alt${i}">${name[0]}</span><span><b>${name}</b> <small>${where}</small><span class="comment">${text}</span></span>`,
        'comment-row',
      ),
    )
    .join('')
}
const space = `<div class="total"><strong>8.62</strong> GiB · 网站数据</div><div class="bar"><i></i><i></i><i></i><i></i></div><div class="legend"><span>视频</span><span>图片</span><span>音频</span><span>其他</span></div>`
function dashboard() {
  const quick = actions.map(([s, t, a], i) => btn(a, icon(s) + t, i ? 'outline' : 'primary')).join('')
  const numbers = [
    ['book', '手记', posts.length, 'posts'],
    ['image', '照片', 86, 'gallery'],
    ['write', '草稿', posts.filter((p) => p.state === '草稿').length, 'drafts'],
    ['chat', '待审核', 2, 'inbox'],
  ]
  return `<section class="welcome"><div class="ridge" style="background-image:url(${photos.ridge})"></div>
    <div class="date">${icon('sun', 17)}2026 年 6 月 18 日　星期四</div><h1>下午好，阿岚。</h1><div class="quick">${quick}</div></section>
    <div class="columns"><div>
    ${block(
      '继续创作',
      jump('全部草稿', 'drafts'),
      posts
        .filter((p) => p.state === '草稿')
        .slice(0, 3)
        .map((p) => postRow(p, 'draft'))
        .join(''),
      'drafts',
    )}
    ${block(
      '最近发布',
      jump('全部手记', 'posts'),
      posts
        .filter((p) => p.state === '已发布')
        .slice(0, 4)
        .map((p) => postRow(p, 'recent'))
        .join(''),
    )}
    </div><div>
    ${block('内容概览', '', `<div class="stats">${numbers.map(([s, l, n, a], i) => btn(a, `<span class="tint t${i}">${icon(s, 21)}</span><span><small>${l}</small><strong>${n}</strong></span>`)).join('')}</div>`)}
    ${block('待处理 <em>2</em>', jump('查看', 'inbox'), interactions())}
    ${block('存储空间', jump('详情', 'storage'), space)}
    </div></div>`
}
function listPage() {
  return `<section class="workspace"><div class="line"><h1>手记管理</h1>${btn('new', icon('plus') + '写手记', 'primary')}</div>
  <div class="filters">${['全部', '已发布', '草稿'].map((t) => btn('filter:' + t, t + ' ' + posts.filter((p) => t === '全部' || p.state === t).length, t === tab ? 'chosen' : '')).join('')}
  <span class="spacer"></span>${tool('grid', grid ? 'list' : 'grid', '切换布局')}</div>
  <div class="line controls"><label>${icon('search', 17)}<input type="search" placeholder="搜索手记标题或正文" aria-label="搜索手记" value="${esc(query)}"></label>
  <select id="privacy" aria-label="按阅读权限筛选"><option value="">全部权限</option>${options(['公开', '仅链接', '密码阅读', '私密'], privacy)}</select></div><div id="entries"></div></section>`
}
function listRows() {
  const found = posts.filter(
    (p) =>
      (tab === '全部' || p.state === tab) &&
      (!privacy || p.privacy === privacy) &&
      (p.title + p.body).includes(query.trim()),
  )
  $('#entries').className = grid ? 'cards' : 'box'
  $('#entries').innerHTML =
    found.map((p) => postRow(p, 'list')).join('') || '<p class="empty">没有匹配的手记，试试其他条件。</p>'
}
function login() {
  return `<main class="login"><section style="background-image:linear-gradient(180deg,#0d251e45,transparent 45%,#0d251ea8),url(${photos.lake})">${logo}<div><h1>山外有山，日子有迹。</h1><p>把走过的路，写进自己的手记。</p></div></section>
    <article><small>山外手记　/　创作工作室</small><h1>欢迎回来</h1>
    <label>邮箱<span>${icon('mail')}alan@example.test</span></label><label>密码<span>${icon('lock')}•••••••••••</span></label>
    ${btn('home', '进入工作台 ' + icon('arrow'), 'primary')}<small>离线设计稿 · 示例账号，无需输入真实凭据</small></article></main>`
}
const options = (items, selected) =>
  items.map((t) => `<option ${selected === t ? 'selected' : ''}>${t}</option>`).join('')
function settings() {
  return `<h2>手记设置</h2><label>阅读权限<select data-field="privacy">${options(['公开', '仅链接', '密码阅读', '私密'], draft.privacy)}</select></label>
  <label>所属栏目<select data-field="category">${options(['生活', '随笔', '旅行'], draft.category)}</select></label>
  ${btn('pick', icon('image') + '更换封面' + icon('right', 16), 'setting')}${btn('sample:文章配乐', icon('music') + '文章配乐' + icon('right', 16), 'setting')}
  ${btn('sample:历史版本', icon('clock') + '历史版本' + icon('right', 16), 'setting')}
  <small>仅演示布局。修改临时保留在本页，刷新后重置。</small>`
}
function editor() {
  return `<header class="editor-bar">${tool('back', 'back', '返回')}<b class="wide">编辑手记</b><small id="status">${icon('check', 15)}演示草稿</small><span class="spacer"></span>
   ${tool('focus', 'focus', focused ? '退出专注' : '专注写作', 'wide')}${tool('settings', 'sliders', '手记设置', 'mobile')}${btn('preview', '预览')}${btn('save', '存草稿', 'primary')}${btn('publish', '发布', 'outline wide')}</header>
   <main class="editor ${focused ? 'focused' : ''}"><article>
   ${btn('pick', img(draft.photo) + `<span>${icon('image', 16)} 更换封面</span>`, 'cover')}
   <input id="title" aria-label="手记标题" placeholder="输入标题…" value="${esc(draft.title)}" maxlength="80">
   <div class="format">${tool('fmt:undo', 'undo', '撤销')}<i></i>${btn('fmt:formatBlock:h2', '标题')}${btn('fmt:bold', '<b>B</b>', '', '加粗')}${btn('fmt:italic', '<em>I</em>', '', '斜体')}${tool('fmt:formatBlock:blockquote', 'quote', '引用')}${tool('fmt:insertUnorderedList', 'list', '列表')}<i></i>${tool('insert', 'image', '插入图片')}${tool('video', 'video', '视频')}</div>
   <div id="body" contenteditable="true" role="textbox" aria-multiline="true" aria-label="手记正文" data-placeholder="从这里开始记录…">${esc(draft.body)}</div>
   <footer><span id="count"></span><small>离线体验 · 不会上传</small></footer></article><aside class="box settings">${settings()}</aside></main>`
}
function render() {
  document.body.className =
    (dark ? 'dark ' : '') + (compact ? 'compact ' : '') + (view === 'editor' ? 'editing' : view)
  app.innerHTML =
    view === 'login'
      ? login()
      : view === 'editor'
        ? editor()
        : shell(view === 'home' ? dashboard() : listPage())
  if (view === 'posts') listRows()
  if (view === 'editor') {
    if (draft.nodes) $('#body').replaceChildren(...draft.nodes.map((node) => node.cloneNode(true)))
    count()
  }
}
function count() {
  $('#count').textContent =
    $('#body').innerText.replace(/\s/g, '').length +
    ' 字 · ' +
    (1 + $('#body').querySelectorAll('img').length) +
    ' 张照片'
}
function capture() {
  draft.title = $('#title').value
  draft.body = $('#body').innerText
  draft.nodes = Array.from($('#body').childNodes, (node) => node.cloneNode(true))
  count()
}
function go(dest) {
  view = dest
  focused = false
  render()
  scrollTo(0, 0)
}
const gallery = (action) =>
  `<div class="gallery">${Object.keys(photos)
    .filter((p) => p !== 'ridge')
    .map((p, i) => btn(action + ':' + p, img(p), '', '样图 ' + (i + 1)))
    .join('')}</div>`
function handle(action) {
  const [key, arg, value] = action.split(':')
  if (dialog.open) dialog.close()
  switch (key) {
    case 'close':
      return
    case 'home':
    case 'login':
      return go(key)
    case 'compact':
      compact = !compact
      return document.body.classList.toggle('compact', compact)
    case 'theme':
      dark = !dark
      return render()
    case 'drafts':
    case 'search':
    case 'posts':
      tab = key === 'drafts' ? '草稿' : '全部'
      query = privacy = ''
      go('posts')
      if (key === 'search') $('input[type=search]').focus()
      return
    case 'filter':
      tab = arg
      return render()
    case 'grid':
      grid = !grid
      return render()
    case 'account':
      return sheet(
        '阿岚 · 管理员',
        `<div class="menu">${btn('theme', icon(dark ? 'sun' : 'moon') + '切换外观')}${btn('login', icon('exit') + '返回登录页')}${menu()}</div><small>离线设计稿，数据均为虚构。刷新重置所有体验内容。</small>`,
      )
    case 'create':
      return sheet('开始创作', `<div class="menu">${actions.map(navItem).join('')}</div>`)
    case 'inbox':
      return sheet(
        '待处理 · 2',
        tasks.map(([n, w, t]) => `<p><b>${n}</b> ${w}</p><blockquote>${t}</blockquote>`).join('') +
          '<small>互动审核界面将在后续阶段完善。</small>',
      )
    case 'storage':
      return sheet(
        '存储空间',
        space +
          '<p>视频 5.70 GiB · 图片 2.10 GiB<br>音频 0.60 GiB · 其他 0.22 GiB</p><small>示意数据，仅展示分类占比，未扫描磁盘。</small>',
      )
    case 'gallery':
      return sheet('媒体库 · 示例照片', gallery('inspect'))
    case 'inspect':
      return sheet('照片预览', img(arg))
    case 'sample':
    case 'album':
    case 'video':
    case 'moment':
      return say((arg || { album: '相册', video: '视频', moment: '时光' }[key]) + ' · 本稿仅示意入口')
    case 'new':
    case 'edit':
      from = view
      draft = arg
        ? { ...posts.find((p) => p.id === Number(arg)) }
        : { photo: 'sun', title: '', body: '', privacy: '私密', category: '生活', state: '草稿' }
      return go('editor')
    case 'back':
      return draft.changed
        ? sheet(
            '离开编辑？',
            `<p>本页还有未存入演示草稿的修改。</p>${btn('save', '保留为演示草稿', 'primary')}${btn('leave', '不保留修改')}`,
          )
        : go(from)
    case 'leave':
      return go(from)
    case 'settings':
      return sheet(
        '编辑选项',
        `<section class="settings">${btn('mobileFocus', icon('focus') + (focused ? '退出专注' : '专注写作 · 隐藏封面'), 'outline')}${settings()}${btn('publish', '发布选项', 'primary')}</section>`,
      )
    case 'mobileFocus':
    case 'focus': {
      focused = !focused
      $('.editor').classList.toggle('focused', focused)
      const button = $('.editor-bar [data-do=focus]')
      button.setAttribute('aria-pressed', String(focused))
      button.title = focused ? '退出专注' : '专注写作'
      return
    }
    case 'pick':
    case 'insert':
      return sheet(
        key === 'pick' ? '选择封面' : '在文末追加示例照片',
        gallery(key === 'pick' ? 'cover' : 'append'),
      )
    case 'cover':
      draft.photo = arg
      $('.cover img').src = photos[arg]
      break
    case 'append':
      $('#body').insertAdjacentHTML('beforeend', img(arg))
      $('#body img:last-child').scrollIntoView({ block: 'center' })
      break
    case 'fmt':
      $('#body').focus()
      document.execCommand(arg, false, value)
      break
    case 'preview':
      capture()
      sheet(
        '阅读预览',
        `<article class="reading">${img(draft.photo)}<h1>${esc(draft.title || '无标题手记')}</h1><div></div></article>`,
      )
      $('.reading div').append(...draft.nodes)
      return
    case 'publish':
      return sheet(
        '发布选项',
        `<p>阅读权限：${draft.privacy}</p><p>仅为离线设计稿，不会发布到网站。</p>${btn('preview', '阅读预览', 'outline')}${btn('save', '保留为演示草稿', 'primary')}`,
      )
    case 'save': {
      capture()
      const index = posts.findIndex((p) => p.id === draft.id && p.state === '草稿')
      if (index >= 0) posts.splice(index, 1)
      posts.unshift({
        ...draft,
        changed: false,
        id: index < 0 ? Math.max(...posts.map((p) => p.id)) + 1 : draft.id,
        time: '刚刚',
        state: '草稿',
        privacy: draft.state === '已发布' ? '私密' : draft.privacy,
      })
      tab = '草稿'
      query = privacy = ''
      go(from)
      return say('已保留为演示草稿 · 刷新后重置')
    }
  }
  changed()
}
function changed() {
  draft.changed = true
  $('#status').textContent = '尚未保留'
  count()
}
document.addEventListener('click', (e) => {
  const button = e.target.closest('[data-do]')
  if (button) handle(button.dataset.do)
  else if (e.target === dialog) dialog.close()
})
document.addEventListener('mousedown', (e) => {
  if (e.target.closest('.format')) e.preventDefault()
})
document.addEventListener('input', (e) => {
  if (e.target.type === 'search') {
    query = e.target.value
    listRows()
  }
  if (e.target.matches('#title,#body')) changed()
})
document.addEventListener('change', (e) => {
  if (e.target.id === 'privacy') {
    privacy = e.target.value
    listRows()
  }
  if (e.target.dataset.field) {
    const field = e.target.dataset.field
    draft[field] = e.target.value
    document.querySelectorAll(`select[data-field=${field}]`).forEach((node) => (node.value = draft[field]))
    changed()
  }
})
document.addEventListener('keydown', (e) => {
  if (!dialog.open && (view === 'home' || view === 'posts') && (e.metaKey || e.ctrlKey) && e.key === 'k') {
    e.preventDefault()
    handle('search')
  }
})
// Only local samples and plain text enter the editable preview. Never import pasted markup.
document.addEventListener('paste', (e) => {
  if (e.target.closest('#body')) {
    e.preventDefault()
    document.execCommand('insertText', false, e.clipboardData.getData('text/plain'))
  }
})
document.addEventListener('drop', (e) => e.preventDefault())
render()
