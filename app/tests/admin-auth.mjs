import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'

// Only called by journey.mjs with a newly provisioned, loopback-only fixture.
export async function authTest({base,adminOrigin,folder,request,login,adminPassword,secret}) {
  assert.match(path.relative('.runs',folder),/^session-[a-zA-Z0-9]+$/)
  const email='member@example.test', password=secret(), adminEmail='admin@example.test'
  const denied=[401,403,404]
  function clean(data) {
    assert(!/"(?:token|refreshedToken|sessions|_sid|hash|salt|password|loginAttempts|lockUntil|resetPassword\w*)"\s*:/.test(JSON.stringify(data)), 'no private authentication fields')
  }
  async function call(action,{body,cookie,origin=adminOrigin,site='same-origin',status=200}={}) {
    const headers={origin,'sec-fetch-site':site}
    if(cookie) headers.cookie=cookie
    if(body) headers['content-type']='application/json'
    const res=await fetch(base+'/api/users/'+action,{method:body?'POST':'GET',headers,body:JSON.stringify(body),redirect:'manual'})
    assert.equal(res.status,status,action+' status: '+res.status)
    assert.match(res.headers.get('cache-control')||'',/private, no-store/)
    const data=res.headers.get('content-type')?.includes('application/json')?await res.json():null
    clean(data)
    const set=res.headers.get('set-cookie')
    if(status!==200) assert(!set)
    return {data,set,cookie:set?.split(';')[0]}
  }
  function cookiePolicy({set,data}) {
    for(const pattern of [/^shanwai-token=.+;/,/; HttpOnly/i,/; SameSite=Strict/i,/; Path=\//i]) assert(pattern.test(set),'protected session cookie')
    assert(/; Secure/i.test(set) && !/; Domain=/i.test(set),'HTTPS host-only cookie')
    assert(Math.abs(data.exp-Date.now()/1000-28800)<10,'8h lifetime')
  }
  const admin=await login(adminEmail,adminPassword)
  const create=(data,status=201)=>request('/api/users',admin.token,'POST',{name:'成员',email,password,role:'author',...data},status)
  await create({password:'short'},400)
  await create({password:'a'.repeat(129)},400)
  const {doc}=await create({})
  clean(doc)
  const url='/api/users/'+doc.id
  const credentials={email,password}
  for(const action of ['first-register','forgot-password','reset-password']) {
    await call(action,{body:credentials,status:404})
  }
  for(const page of ['create-first-user','reset/example']) {
    const res=await fetch(base+'/admin/'+page,{redirect:'manual'})
    assert.equal(res.status,404)
    assert.match(res.headers.get('cache-control')||'',/private, no-store/)
    assert(!(await res.text()).includes('<form'))
  }
  assert((await (await fetch(base+'/admin/forgot')).text()).includes('联系管理员'))
  await call('login',{body:credentials,origin:'https://other.example.test',status:403})
  await call('login',{body:credentials,site:'cross-site',status:403})
  const first=await call('login',{body:credentials})
  cookiePolicy(first)
  const cookie=first.cookie
  assert.equal((await call('me',{cookie})).data.user.id,doc.id)
  assert.equal((await call('me',{cookie,origin:'https://other.example.test'})).data.user,null)
  await call('logout',{body:{},cookie,origin:'https://other.example.test',status:403})
  const refreshed=await call('refresh-token',{cookie,body:{}})
  cookiePolicy(refreshed)
  const second=await login(email,password)
  clean(await request(url,second.token))
  await request('/api/users/'+admin.user.id,second.token,'GET',undefined,denied)
  await request(url,second.token,'PATCH',{role:'admin'},denied)
  await request('/api/users',second.token,'POST',{...credentials,role:'admin'},denied)
  await request('/api/users/'+admin.user.id,admin.token,'PATCH',{role:'author'},403)
  await request(url,admin.token,'PATCH',{password:'short'},400)
  const loggedOut=await call('logout',{cookie:refreshed.cookie,body:{}})
  assert(/^shanwai-token=;/.test(loggedOut.set),'cleared cookie')
  assert.equal((await call('me',{cookie})).data.user,null)
  const valid=async token=>assert.equal((await request('/api/users/me',token)).user?.id,doc.id)
  const revoked=async token=>assert.equal((await request('/api/users/me',token)).user,null)
  await valid(second.token)
  const third=await login(email,password)
  await request('/api/users/logout?allSessions=true',third.token,'POST',{})
  await revoked(second.token);await revoked(third.token)
  const [phone,laptop]=await Promise.all([login(email,password),login(email,password)])
  await valid(phone.token);await valid(laptop.token)
  const [renewed]=await Promise.all([
    request('/api/users/refresh-token',phone.token,'POST',{},[200,403]),
    request('/api/users/logout',phone.token,'POST',{}),
  ])
  clean(renewed)
  await revoked(phone.token);await valid(laptop.token)
  await request('/api/users/refresh-token',phone.token,'POST',{},403)
  console.log('PASS account boundaries, recovery disabled, CSRF, cookie, concurrent refresh/logout and single/all logout')

  const wrong={email,password:secret()}
  const fail=async body=>(await call('login',{body,status:401})).data
  const unknown=await fail({...wrong,email:'absent@example.test'})
  for(let i=0;i<4;i++) assert.deepEqual(await fail(wrong),unknown)
  const db=new DatabaseSync(path.join(folder,'site.sqlite'),{readOnly:true})
  try {
    const lock=()=>db.prepare('SELECT login_attempts AS n,lock_until AS until,reset_password_token AS reset FROM users WHERE id=?').get(doc.id)
    assert.equal(lock().n,4); assert(!lock().until && !lock().reset)
    assert.deepEqual(await fail(wrong),unknown)
    assert.equal(lock().n,5);assert(Math.abs(Date.parse(lock().until)-Date.now()-600000)<10000)
    assert.deepEqual(await fail(credentials),unknown)
    await request('/api/users/unlock',null,'POST',{email},denied)
    await request('/api/users/unlock',admin.token,'POST',{email})
    assert(!lock().until && !lock().n)
  } finally { db.close() }
  const author=await login(email,password)
  await request('/api/users/unlock',author.token,'POST',{email},denied)
  await request(url,admin.token,'PATCH',{name:'改名'})
  await valid(author.token)
  await request(url,admin.token,'PATCH',{role:'admin'})
  await revoked(author.token)
  const promoted=await login(email,password)
  assert.equal(promoted.user.role,'admin')
  await request(url,admin.token,'PATCH',{role:'author'})
  await revoked(promoted.token)
  const old=await login(email,password)
  const renamed='new@example.test'
  await request(url,admin.token,'PATCH',{email:renamed})
  await revoked(old.token)
  const a=await login(renamed,password), b=await login(renamed,password), next=secret()
  await request(url,admin.token,'PATCH',{password:next})
  await revoked(a.token);await revoked(b.token)
  await fail({email:renamed,password})
  await valid((await login(renamed,next)).token)
  const other=await login(adminEmail,adminPassword), newAdmin=secret()
  await request('/api/users/'+admin.user.id,admin.token,'PATCH',{password:newAdmin})
  await revoked(admin.token);await revoked(other.token)
  assert.equal((await login(adminEmail,newAdmin)).user.role,'admin')
  console.log('PASS lock threshold/duration, generic failures, admin-only unlock, role/email/password revocation')
}
