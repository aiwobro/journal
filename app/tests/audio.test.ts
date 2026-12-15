import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { audioResponse, videoResponse } from '../src/audioStream.ts'

// Transport is byte-agnostic. Reuse an existing public fixture; no private data or temp files.
const file = '../samples/lake.jpg'
const bytes = readFileSync(file)
const source = { file, type: 'audio/mpeg' as const }
function request(range?: string, method = 'GET', signal?: AbortSignal) {
  return new Request('http://localhost/listen', { method, signal, headers: range ? { range } : {} })
}
const allow = async () => source

test('every GET, HEAD and invalid range rechecks permission before revealing size or type', async () => {
  let allowed = true, checks = 0
  const grant = async () => { checks++; return allowed ? source : null }
  const first = await audioResponse(request('bytes=0-1'), grant)
  assert.equal(first.status, 206)
  await first.arrayBuffer()
  allowed = false
  for (const method of ['GET', 'HEAD']) {
    for (const range of [undefined, 'bytes=2-4', 'bytes=99-1']) {
      const response = await audioResponse(request(range, method), grant)
      assert.equal(response.status, 404)
      assert.equal(response.body, null)
      for (const h of ['content-length','content-range','accept-ranges','content-type','content-disposition'])
        assert.equal(response.headers.get(h), null)
      assert.match(response.headers.get('cache-control')!, /no-store/)
    }
  }
  assert.equal(checks, 7)
})

test('byte-exact reads, bounded chunks, HEAD, clamping, open and suffix ranges', async () => {
  const size = bytes.length
  const head = await audioResponse(request('bytes=0-1', 'HEAD'), allow)
  assert.equal(head.status, 200)
  assert.equal(head.body, null)
  assert.equal(head.headers.get('content-length'), String(size))
  const full = await audioResponse(request(), allow)
  assert.equal(full.status, 200)
  const reader = full.body!.getReader()
  let n = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    assert(value.length <= 65536)
    assert(bytes.subarray(n, n + value.length).equals(value))
    n += value.length
  }
  assert.equal(n, size)
  for (const [range, start, end] of [
    ['0-1', 0, 1], ['107-107',107,107], ['1-200000',1,200000],
    ['-50',size-50,size-1], [size-30+'-',size-30,size-1], [size-3+'-'+size,size-3,size-1],
  ] as const) {
    const result = await audioResponse(request('bytes='+range), allow)
    assert.equal(result.status, 206)
    assert.equal(result.headers.get('content-range'), 'bytes '+start+'-'+end+'/'+size)
    assert.equal(result.headers.get('content-length'), String(end-start+1))
    assert.equal(result.headers.get('accept-ranges'), 'bytes')
    assert.equal(result.headers.get('cache-control'), 'private, no-store')
    assert(bytes.subarray(start,end+1).equals(new Uint8Array(await result.arrayBuffer())))
  }
})

test('MP4 transport: fresh grants, HEAD, byte probe, revocation and shared stream budget', async () => {
  let visible = true, checks = 0
  const grant = async () => {
    checks++
    return visible ? { file, type: 'video/mp4' as const } : null
  }
  const head = await videoResponse(request('bytes=0-1', 'HEAD'), grant)
  assert.equal(head.status, 200)
  assert.equal(head.body, null)
  assert.equal(head.headers.get('x-video-bytes'), String(bytes.length))
  assert.equal(head.headers.get('x-audio-bytes'), null)
  const probe = await videoResponse(request('bytes=0-1'), grant)
  assert.equal(probe.status, 206)
  assert.equal(probe.headers.get('content-type'), 'video/mp4')
  assert.equal(probe.headers.get('content-range'), `bytes 0-1/${bytes.length}`)
  assert(bytes.subarray(0,2).equals(new Uint8Array(await probe.arrayBuffer())))
  const invalid = await videoResponse(request('bytes=50-2'), grant)
  assert.equal(invalid.status, 416)
  visible = false
  for (const method of ['GET', 'HEAD']) for (const range of [undefined, 'bytes=2-', 'bytes=50-2']) {
    const denied = await videoResponse(request(range, method), grant)
    assert.equal(denied.status, 404)
    assert.equal(denied.body, null)
    assert.equal(denied.headers.get('cache-control'), 'private, no-store')
    for (const header of ['content-range','content-type','accept-ranges','content-length','x-video-bytes'])
      assert.equal(denied.headers.get(header), null)
  }
  assert.equal(checks, 9)
  visible = true
  const open = await Promise.all(Array.from({length:12}, () => videoResponse(request(), grant)))
  try {
    assert(open.every(r => r.status === 200))
    assert.equal((await audioResponse(request(), allow)).status, 503)
  } finally {
    await Promise.all(open.map(r => r.body?.cancel()))
  }
  assert.equal((await audioResponse(request(undefined, 'HEAD'), allow)).status, 200)
})

test('unsatisfiable and unsupported ranges fail closed; no leaked slots', async () => {
  for (const range of ['0-1,3-4', '2-1', bytes.length+'-', '-0', '-', '1e4-', '9'.repeat(50)+'-']) {
    const res = await audioResponse(request('bytes='+range), allow)
    assert.equal(res.status,416)
    assert.equal(res.headers.get('content-range'), 'bytes */'+bytes.length)
    assert.equal(res.body,null)
  }
  const controller = new AbortController()
  const open = await Promise.all(Array.from({length:12}, () => audioResponse(request(undefined,'GET',controller.signal),allow)))
  assert(open.every(r => r.status===200))
  assert.equal((await audioResponse(request(),allow)).status,503)
  await open[0].body!.cancel()
  controller.abort()
  await Promise.all(open.slice(1).map(r => assert.rejects(r.arrayBuffer())))
  assert.equal((await audioResponse(request(undefined,'HEAD'),allow)).status,200)
})
