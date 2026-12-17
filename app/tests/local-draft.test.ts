import assert from 'node:assert/strict'
import test from 'node:test'
import { draftAccount, draftContent, draftText, lifetime, restoreFields } from '../src/localDraft.ts'

const hidden = 'secret-must-not-be-persisted'
const text = {type:'text',text:'正文',style:hidden,format:1,token:hidden}
const body = {root:{type:'root',children:[
  {type:'paragraph',children:[text,{type:'link',fields:{url:'https://example.test/?token='+hidden},children:[text]}]},
  {type:'block',fields:{blockType:'snippet',language:'js',code:'let a=1',token:hidden}},
  {type:'upload',relationTo:'media',value:{id:27,filename:hidden,owner:{email:hidden}},fields:{caption:'图注',place:'湖边',url:hidden}},
  {type:'block',fields:{blockType:'film',video:12,sourceKey:hidden}},
]}}

test('local storage projects only editable writing and numeric references',()=>{
  const content=draftContent({title:'随笔',category:'travel',body,cover:{id:3,url:hidden},soundtrack:{id:4,sourceKey:hidden},
    _status:'published',visibility:'password',newReadingPassword:hidden,readingDigest:hidden,cookie:hidden,owner:hidden})
  assert(!JSON.stringify(content).includes(hidden))
  assert.equal(content.cover,3)
  assert.equal(content.soundtrack,4)
  assert.equal(content.body?.root.children?.[2].value,27)
  assert.deepEqual(content.body?.root.children?.[2].fields,{caption:'图注',place:'湖边'})
  assert.match(draftText(content),/正文正文\nlet a=1\n\[照片\] 图注/)
  assert.deepEqual(draftContent(content),content)
})

test('recovery projects again and cannot publish, change reader policy or overwrite an existing ID',()=>{
  const fields=restoreFields(Object.assign(draftContent({title:'书写',category:'tech',body}),{
    _status:'published',visibility:'public',commentsEnabled:true,likesEnabled:true,id:99,updatedAt:hidden,password:hidden}))
  assert.equal(fields.title,'本机恢复 · 书写')
  assert.equal(fields.visibility,'private')
  assert.equal(fields._status,'draft')
  assert(!fields.commentsEnabled && !fields.likesEnabled)
  assert(!('id' in fields) && !('updatedAt' in fields) && !JSON.stringify(fields).includes(hidden))
  assert.throws(()=>draftContent({body:{root:{type:'root',children:[{type:'raw-html',value:hidden}]}}}))
  assert.throws(()=>draftContent({body:{root:{type:'root',children:[{type:'upload',relationTo:'users',value:1}]}}}))
})

test('visible link text, block values and captions cannot retain recognizable credentials',()=>{
  const fields=draftContent({title:'https://example.test/p/3/invite#'+hidden,body:{root:{type:'root',children:[
    {type:'paragraph',children:[{type:'link',fields:{url:hidden},children:[{type:'text',text:'/invite#'+hidden}]}]},
    {type:'upload',relationTo:'media',value:1,fields:{caption:'?token='+hidden}},
    {type:'block',fields:{blockType:'callout',message:'Authorization: Bearer '+hidden}},
  ]}}})
  assert(!JSON.stringify(fields).includes(hidden))
  assert.match(draftText(fields),/已隐藏/)
})

test('account key is stable across logins, not reused for a recreated account',()=>{
  const user={id:2,createdAt:'2026-01-01T00:00:00.000Z'}
  assert.equal(draftAccount(null),null)
  assert.equal(draftAccount({id:2}),null)
  assert.notEqual(draftAccount(user),draftAccount({...user,id:3}))
  assert.notEqual(draftAccount(user),draftAccount({...user,createdAt:'2026-01-01T00:00:01.000Z'}))
  assert.equal(draftAccount(user),draftAccount({...user}))
  assert.equal(lifetime,604800000)
})
