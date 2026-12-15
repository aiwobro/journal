import test from 'node:test'
import assert from 'node:assert/strict'
import {coordinates,consent,position,projection,works,stops,type City,type Position} from '../src/travelRules.ts'
import {invitation,issue,granted,type Resource} from '../src/readingAccess.ts'

test('strict WGS84 pairs; exact confirmation belongs to an existing place, pair and audience',()=>{
  const p:Position={mode:'exact',lat:'-90',lon:'180'}
  assert.deepEqual(coordinates(p),{lat:-90,lon:180})
  for(const lat of ['90.0000001','1e2','Infinity','-91','30,2',' 1','3.','',true,NaN,null])
    assert.equal(position({...p,lat},1,'public',true),null)
  assert(!coordinates({...p,lon:'181'}))
  assert(!position(p,1,'public',true))
  p.confirmation=consent(1,'public',p)
  assert(position(p,1,'public',true))
  assert(!position(p,2,'public',true))
  assert(!position(p,1,'password',true))
  assert(!position({...p,lat:'0'},1,'public',true))
  assert(!position({...p,mode:'typo'},1,'public',true))
})
test('coarse and text projections are independent of all private coordinates',()=>{
  const city:City={id:1,name:'A',zh:'甲',lat:10,lon:11,capital:false,code:'JP'}
  const capital={...city,id:2,lat:20,lon:21,capital:true}
  for(const mode of ['city','region','text','hidden'] as const){
    const a=projection({mode,lat:'1',lon:'2'},city,capital)
    assert.deepEqual(a,projection({mode,lat:'58',lon:'129'},city,capital))
    if(mode==='hidden')assert.equal(a,null)
    if(mode==='text')assert(!a?.point)
    if(mode==='city')assert.deepEqual(a?.point,{lat:10,lon:11})
    if(mode==='region'){assert.equal(a?.city,'');assert.deepEqual(a?.point,{lat:20,lon:21})}
  }
})
test('stops allow revisits but reject impossible dates; work links are typed and bounded',()=>{
  const row={place:1,arrival:'2024-02-29',departure:'2024-03-01'}
  assert.deepEqual(stops([{...row,lat:0},row]),[row,row])
  assert(!stops([{...row,arrival:'2023-02-29'}]))
  assert(!stops([{...row,arrival:'2025-01-01'}]))
  assert(!stops(Array(41).fill(row)))
  assert(!works([{id:1,kind:'media'}]));assert(!works(Array(2).fill({id:2,kind:'posts'})))
  assert.equal(works([{id:1,kind:'albums'},{id:1,kind:'videos'}])?.length,2)
})
test('six independent grant and share domains',()=>{
  const types:Resource[]=['places','trips','post','video','album','music']
  const editions=types.map(resource=>({resource,id:1,visibility:'link' as const,createdAt:'a',updatedAt:'b'}))
  assert.equal(new Set(editions.map(e=>invitation(e,'test'))).size,6)
  for(const a of editions)for(const b of editions)assert.equal(granted(a,issue(b,'test'),'test'),a===b)
})
