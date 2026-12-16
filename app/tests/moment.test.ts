import test from 'node:test'
import assert from 'node:assert/strict'
import {cleanDates,validDate,visibleDates,references,linkConsent,dateLine} from '../src/momentRules.ts'
import {invitation,issue,granted,type Resource} from '../src/readingAccess.ts'
import {randomBytes} from 'node:crypto'

test('civil date precision, leap days, intervals, future protection',()=>{
  const show=(start:string,end='',display=16,ongoing=false)=>visibleDates({start,end,display,ongoing},'2026-02-28T12:00')
  for(const s of ['','2001-00','2023-02-29','1900-02-29','2019-06-31','2002-06-12T24:00','2002-06-12T15:60','2025-02-01Z'])assert(!validDate(s))
  assert(validDate('2000-02-29'))
  assert.equal(show('2018')?.date,'2018')
  assert.equal(show('2018-03')?.date,'2018-03')
  assert.equal(show('2020-02-29T00:15')?.date,'2020-02-29T00:15')
  assert.equal(show('2025-12-31','2026-01-01',7)?.until,'2026-01')
  assert.equal(show('2025-01-01','2025-09-12',4)?.until,'')
  assert.equal(dateLine({...show('2019','',4,true)!,approx:true}),'约 2019年 — 至今')
  assert(!show('2025-12','2025-11-30'));assert(!show('2025','2026',4,true))
  assert(!show('2026-02-28T12:01','',4));assert(!show('2025','2027',4))
  assert(!cleanDates({start:'2024',display:8}))
})
test('reference allowlist and opt-in binding',()=>{
  const ref={kind:'places' as const,id:1}
  assert(!references([ref,ref]));assert(!references([{kind:'media',id:1}]))
  assert.deepEqual(references([{...ref,position:{},title:'x'}]),[ref])
  const confirm=(visibility='private',stamp='a',display=4)=>linkConsent(1,visibility,true,false,{start:'2020-09',display},[ref],stamp)
  assert.notEqual(confirm(),confirm('public'));assert.notEqual(confirm(),confirm('private','b'))
  assert.notEqual(confirm(),confirm('private','a',7))
})
test('seven independent authorization domains',()=>{
  const secret=randomBytes(32).toString('hex')
  const kinds:Resource[]=['post','album','music','video','places','trips','moment']
  const docs=kinds.map(resource=>({resource,id:1,visibility:'link' as const,createdAt:'1',updatedAt:'2'}))
  assert.equal(new Set(docs.map(d=>invitation(d,secret))).size,7)
  for(const a of docs)for(const b of docs)assert.equal(granted(b,issue(a,secret),secret),a===b)
})
