import assert from 'node:assert/strict'

export async function historyTest({request,phone,bob}) {
  for(const slug of ['posts','albums','music','videos','places','trips','moments']) {
    const root='/api/'+slug, token=phone.token
    const initial={title:'历史标题',visibility:'public',_status:'draft'}
    const {doc}=await request(root+'?draft=true',token,'POST',initial,201)
    const url=root+'/'+doc.id+'?draft=true&depth=0'
    const history=root+'/versions?where[parent][equals]='+doc.id
    const version=(await request(history,token)).docs[0]
    const restore=root+'/versions/'+version.id
    const head=()=>request(url,token)
    const revision=updatedAt=>({'X-Restore-Base':updatedAt})
    await request(url,token,'PATCH',{...initial,title:'保留新版',visibility:'private',updatedAt:doc.updatedAt})
    const base=(await head()).updatedAt
    await request(restore+'?draft=true',bob.token,'POST',{},[401,403,404],revision(base))
    await request(restore,token,'POST',{},400,revision(base))
    await request(restore+'?draft=true',token,'POST',{},428)
    await request(restore+'?draft=true',token,'POST',{},409,revision(doc.updatedAt))
    assert.equal((await head()).updatedAt,base)
    const results=await Promise.all([0,1].map(()=>request(restore+'?draft=true',token,'POST',{},[200,409],revision(base))))
    assert.equal(results.filter(r=>r.errors).length,1)
    const draft=await head()
    assert.equal(draft.title,initial.title)
    assert.equal(draft._status,'draft')
    assert.equal(draft.visibility,'private')
    assert.notEqual(draft.updatedAt,base)
    console.log('PASS revision, owner, draft only, concurrent restore and retained privacy:',slug)
  }
}
