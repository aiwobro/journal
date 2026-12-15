// Public fixtures, used by the isolated editor test and the static reader demo only.
export const title='带着相机去湖边：两天一夜的行囊'
export const intro='出门前，我把背包里的东西摊在地板上。两天，一台相机，能不能只带一个小包？'
export const markdown=[
  '## 出发之前', '',
  '常用的东西放在最上面。轻一点，路上才有空停下来，看看光是怎么穿过树林的。','',
  '### 随身清单','',
  '- [x] 相机、定焦镜头','- [x] 备用电池','- [ ] 雨衣和水壶','',
  '### 两个人的旅行账本','',
  '| 项目 | 费用 | 数量 | 备注 | 支付方式 |',
  '| --- | --- | --- | --- | --- |',
  '| 车票 | 320 元 | 2 张 | 往返 | 线上 |',
  '| 民宿 | 460 元 | 1 晚 | 含早 | 到店 |',
  '| 租船 | 90 元 | 1 次 | 一小时 | 现场 |','',
  '---','',
  '## 从湖边回来','',
  '> 一趟旅行结束的标志，是照片终于都找到了自己的位置。','',
  '#### 按拍摄日整理','',
  '我用 **日期** 做文件夹名。先保留原始文件，再选出想分享的照片。','',
  '```javascript',
  '// 用日期整理旅行照片',
  'const trip = "湖畔"',
  'function album(day) {',
  '  return [day, trip].join(" · ")',
  '}',
  'console.log(album("06-18"))',
  '```','',
  '关于日期的处理，可以参考 [MDN 日期文档](https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Reference/Global_Objects/Date)。',
].join('\n')
export const extras=[
  {blockType:'callout',tone:'提示',message:'出门前先试拍一张，检查存储卡和电池。'},
  {blockType:'fold',summary:'展开看我的归档习惯',message:'原片和导出文件分开放。完成第二份备份、确认能读之后，再整理存储卡。'},
]
export const gallery=[
  ['italy','清晨的船头','湖心'],['forest','树叶缝里的光','北岸'],['lake','回到小木屋','码头'],
]
