import type { CollectionConfig, Field } from 'payload'
import { own } from './access'
import { moderationHooks } from './mutationHooks'

// No public REST writes. The reader route derives article, owner, identity and state.
const fixed = { access: { update: () => false }, admin: { readOnly: true } } as const
const fields: Field[] = [
  { name: 'status', type: 'select', label: '审核状态', required: true, index: true, defaultValue: 'pending',
    options: [{label:'待审核',value:'pending'}, {label:'通过',value:'approved'}, {label:'隐藏',value:'hidden'}],
    admin: { description: '保存后生效。隐藏主评论会同时隐藏其下的回复，单独隐藏的回复不会随主评论恢复。' } },
  { name: 'post', label: '所属手记', type:'relationship', relationTo:'posts', required:true, index:true, ...fixed },
  { name: 'visit', type: 'ui', admin: { components: { Field: './ReadingControls#CommentLink' } } },
  { name: 'nickname', type:'text', label:'昵称', required:true, ...fixed },
  { name: 'kind', type:'select', label:'身份', required:true, ...fixed,
    options: [{label:'访客',value:'visitor'}, {label:'作者',value:'author'}, {label:'管理员',value:'admin'}] },
  { name: 'message', type:'textarea', label:'内容', required:true, maxLength: 1000, ...fixed },
  { name: 'parent', type:'number', label:'回复的主评论编号', index:true, ...fixed },
  { name: 'scope', type:'text', label:'发布范围', required:true, ...fixed },
  { name: 'owner', type:'number', label:'文章作者编号', required:true, index:true, ...fixed },
]

export const comments: CollectionConfig = {
  slug:'comments', labels: { singular:'评论', plural:'评论审核' },
  admin: { useAsTitle:'nickname', listSearchableFields:['nickname','message'], hideAPIURL:true, defaultColumns:['status','post','nickname','message','createdAt'] },
  defaultSort:'-createdAt', disableDuplicate:true, disableBulkEdit:true, lockDocuments:false,
  hooks: moderationHooks,
  indexes: [{ fields:['post','owner','scope','status','parent'] }, { fields:['post','status'] }],
  access: { read:own(), update:own(), create:()=>false, delete:()=>false },
  fields,
}
