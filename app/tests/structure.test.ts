import test from 'node:test'
import assert from 'node:assert/strict'
import { importMarkdown } from '../src/markdown.ts'
import { formatError, publicLink } from '../src/structure.ts'

test('local Markdown builds editable headings, tables, nested lists and code',()=>{
  const md = '## 二级\n\n|A|B|\n|---|---|\n|1|2|\n\n- outer\n  - inner\n\n```js\nconst a = 3\n```'
  const {nodes} = importMarkdown(md,()=> 'fixture')
  assert.deepEqual(nodes.map(n=>n.type),['heading','table','list','block'])
  assert.equal(nodes[1].children?.[0].children?.[0].headerState,1)
  assert.equal(nodes[2].children?.[1].children?.[0].type,'list')
  assert.equal(nodes[3].fields?.language,'javascript')
  const code = importMarkdown('`a < b && c`',()=> 'fixture')
  assert.equal(code.nodes[0].children?.[0].text,'a < b && c')
})
test('import does not embed images, HTML or unsafe links',()=>{
  const {nodes,simplified} = importMarkdown('![alt][img]\n\n[img]: https://example.test/a.jpg\n\n[x](javascript:bad)\n\n<img src="https://example.test/test">',()=> 'fixture')
  assert(simplified>=3)
  assert(!/"type":"(upload|link)"|a.jpg/.test(JSON.stringify(nodes)))
  for(const url of ['javascript:alert(1)','data:text/html,a','//test','https://a:b@test/','https://test/%61dmin','https://test/api/media/file/a']) {
    assert.equal(publicLink(url),undefined)
    assert(formatError({root:{type:'link',fields:{linkType:'custom',url}}}))
  }
  assert.equal(publicLink('https://example.org/guide'),'https://example.org/guide')
})
test('table spans, cell budget and import length are bounded',()=>{
  assert(formatError({root:{type:'tablecell',colSpan:-1}}))
  assert(formatError({root:{type:'table',children:Array(2001).fill({type:'tablecell'})}}))
  assert.throws(()=>importMarkdown('x'.repeat(65537),()=> 'fixture'))
})
