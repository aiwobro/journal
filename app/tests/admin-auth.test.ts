import assert from 'node:assert/strict'
import test from 'node:test'
import { adminCookies, adminOrigin, origin, safeError, validAdminWrite, validMemberPassword } from '../src/adminAuth.ts'

test('后台默认 HTTPS；仅显式回环地址允许明文测试，不采信代理头', () => {
  assert.equal(adminOrigin(), 'https://nihao.keqiao.wang')
  assert.deepEqual(adminCookies, { sameSite: 'Strict', secure: origin.startsWith('https:') })
  for (const url of ['https://site.example', 'http://localhost:3000', 'http://[::1]', 'http://127.0.0.1:3210']) {
    assert.equal(adminOrigin(url), url)
  }
  for (const url of ['http://site.example', 'http://localhost.example', 'https://a:b@site.example', 'https://site.example/path', 'null', '']) {
    assert.throws(() => adminOrigin(url))
  }
  assert(validAdminWrite(new Headers({origin, 'sec-fetch-site':'same-origin'}), true))
  assert(!validAdminWrite(new Headers({origin:'https://other.example', 'x-forwarded-host':'other.example'}), false))
  assert(!validAdminWrite(new Headers({origin, 'sec-fetch-site':'same-site'}), false))
  assert(!validAdminWrite(new Headers({cookie:'test=1'}), false))
  assert(!validAdminWrite(new Headers(), true))
  assert(validAdminWrite(new Headers({authorization:'JWT test'}), false))
})

test('成员口令边界与错误日志脱敏', () => {
  for (const n of [16,128]) assert(validMemberPassword('a'.repeat(n)))
  for (const value of [null, {}, ' '.repeat(20), 'a'.repeat(15)+' ', 'a'.repeat(129)]) assert(!validMemberPassword(value))
  assert.deepEqual(safeError({message:'private',status:401,cause:{token:'private'},stack:'private'}), {status:401})
  assert.deepEqual(safeError(new Error('private')), {status:500})
})
