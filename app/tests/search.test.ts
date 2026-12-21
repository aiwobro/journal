import assert from 'node:assert/strict'
import test from 'node:test'
import { display, excerpt, proseText, terms } from '../src/searchText.ts'

test('literal Chinese, punctuation, width, case and limits',()=>{
  assert.deepEqual(terms('山 湖边 ＡＢＣ abc % *'),['abc','湖边','山','%','*'])
  for(const q of [null,{},'  ','湖\u0000边','a b c d e f','字'.repeat(61)])assert.deepEqual(terms(q),[])
  assert.equal(display('　生活　　手记  '),'生活 手记')
  const text='桥'.repeat(180)+'湖边'+'山'.repeat(480)
  const part=excerpt(text,['湖边'])
  assert(part.includes('湖边')&&part.length<=134&&part.startsWith('…')&&part.endsWith('…'))
})

test('match formatted text across siblings, never index hidden fields and linked objects',()=>{
  const leak='不可检索'
  const text=proseText({root:{type:'root',children:[
    {type:'paragraph',children:[{type:'text',text:'湖',format:1},
      {type:'link',fields:{url:leak},children:[{type:'text',text:'边'}]}]},
    {type:'upload',value:{title:leak},fields:{place:leak,message:leak}},
    {type:'block',fields:{blockType:'film',video:43,message:leak}},
    {type:'block',fields:{blockType:'fold',summary:'行程',message:'石桥',code:leak}},
    {type:'block',fields:{blockType:'snippet',code:'const n = 1',message:leak}},
    {type:'unknown',children:[{type:'text',text:leak}]},
    {type:'table',children:[{type:'tablerow',children:[{type:'tablecell',children:[{type:'text',text:'清晨'}]}]}]},
  ]}})
  assert.equal(text,'湖边 行程 石桥 const n = 1 清晨')
})
