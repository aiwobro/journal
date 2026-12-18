import type { CollectionConfig } from 'payload'
import { adminOnly } from './access'
import { moderationHooks } from './mutationHooks'

// This inbox is site-wide. Article ownership must never grant moderation access.
const fixed = { access:{ update:()=>false }, admin:{ readOnly:true } } as const
export const letters: CollectionConfig = {
  slug:'letters', labels:{ singular:'留言', plural:'留言审核' },
  admin:{ useAsTitle:'nickname', listSearchableFields:['nickname','message'], hideAPIURL:true, defaultColumns:['status','nickname','kind','message','createdAt'] },
  access:{ read:adminOnly, update:adminOnly, create:()=>false, delete:()=>false },
  defaultSort:'-createdAt', disableDuplicate:true, disableBulkEdit:true, lockDocuments:false,
  hooks: moderationHooks,
  indexes:[{fields:['status','parent']}],
  fields:[
    { name:'status', label:'审核状态', type:'select', required:true, defaultValue:'pending',
      options:[{label:'待审核',value:'pending'},{label:'通过',value:'approved'},{label:'隐藏',value:'hidden'}],
      admin:{description:'通过后全站公开。隐藏主留言会同时隐藏其回复；恢复时不会恢复单独隐藏的回复。'} },
    { name:'visit', type:'ui', admin:{components:{Field:'./ReadingControls#LetterLink'}} },
    { name:'nickname', label:'昵称', type:'text', required:true, ...fixed },
    { name:'kind', label:'身份', type:'select', required:true, ...fixed,
      options:[{label:'访客',value:'visitor'},{label:'作者',value:'author'},{label:'管理员',value:'admin'}] },
    { name:'message', label:'内容', type:'textarea', required:true, maxLength:1000, ...fixed },
    { name:'parent', label:'回复的主留言编号', type:'number', ...fixed },
  ],
}
