import assert from 'node:assert/strict'
import { test } from 'node:test'
import { own, relationshipID, setOwner, inlineImageIDs, postImageIDs, postPhotoLimit } from '../src/access.ts'

test('only positive integer IDs and populated relationship IDs', () => {
  assert.equal(relationshipID({id: 9}), 9)
  assert.equal(relationshipID('10'), 10)
  for (const id of ['../9', '1.5', '-1', Infinity, 0, ['1'], {value: 1}, null, true]) {
    assert.equal(relationshipID(id), null)
  }
})

test('extract only inline image references, including populated values and nested nodes', () => {
  const inline = (value, relationTo='media') => ({ type:'upload', relationTo, value })
  const root = children => ({ root: { type:'root', children } })
  const state = root([inline(8), {type:'paragraph', children:[inline({id:3}), inline(8)]},
    {type:'text', text:'No uploads here', metadata: inline(99)}])
  assert.deepEqual([...inlineImageIDs(state)].sort(),[3,8])
  assert.equal(inlineImageIDs(root([inline(1,'users')])),null)
  assert.equal(inlineImageIDs(root([inline({url:'/guess'})])),null)
  assert.equal(inlineImageIDs(root([inline('') ])),null)
  assert.deepEqual([...inlineImageIDs(undefined)],[])
})

test('post quota counts distinct cover and inline IDs, including removals and unfinished uploads', () => {
  const children = Array.from({length:77}, (_,i)=>({type:'upload',relationTo:'media',value:i+1}))
  const body = {root:{type:'root',children}}
  const slots = cover => postPhotoLimit - postImageIDs(body,cover).size
  assert.equal(slots({id:1}),3)
  assert.equal(slots(78),2)
  children.push(children[0])
  assert.equal(slots('1'),3)
  children.splice(1,1)
  assert.equal(slots(1),4)
  assert.equal(postImageIDs(body,{}),null)
  children.push({type:'upload',relationTo:'media'})
  assert.equal(postImageIDs(body,null),null)
})

test('anonymous, author and admin reads, including the version collection', () => {
  assert.equal(own()({ req: {} }), false)
  assert.equal(own()({ req: { user: { id: 1, role: 'admin' } } }), true)
  for (const field of ['owner', 'version.owner', 'id']) {
    assert.deepEqual(own(field)({ req: { user: { id: 2, role: 'author' } } }), { [field]: { equals: 2 } })
  }
})

test('creation, updates and admin edits cannot transfer ownership', () => {
  const req = { user: { id: 3, role: 'author' } }
  const data = { title: '草稿', owner: 9 }
  assert.equal(setOwner({ data, req, operation: 'create' }).owner, 3)
  const edit = { data, req, operation: 'update', originalDoc: { owner: { id: 2 } } }
  assert.throws(() => setOwner(edit))
  assert.equal(setOwner({ ...edit, req: { user: { id: 1, role: 'admin' } } }).owner, 2)
})
