import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mediaPolicy as policy, prepareDirectory } from '../../../mediaFiles'
import path from 'node:path'
import { getPayload } from 'payload'
import config, { dataDir } from '@payload-config'
import { uploadSpace } from '../../../storageSpace'
import { relationshipID } from '../../../access'
import { library, playback, sound, soundDir } from '../../../soundLibrary'
import { audioResponse } from '../../../audioStream'

const reply = (status:number,data:object={})=>Response.json(data,{status,headers:policy})
async function identity(request:Request) {
  const cms = await getPayload({config})
  return (await cms.auth({headers:request.headers})).user
}

export async function GET(request:Request) {
  const user = await identity(request)
  const query = new URL(request.url).searchParams
  const owner = relationshipID(query.get('owner') ?? user?.id)
  if (!user || !owner || (user.role!=='admin' && owner!==user.id)) return reply(404)
  if (!query.has('key')) {
    const page = relationshipID(query.get('page') ?? 1)
    if (!page || page>100) return reply(400)
    return reply(200,await library(owner,page))
  }
  const clip = await sound(owner,query.get('key'))
  if (!clip) return reply(404)
  if (query.has('tags')) {
    return audioResponse(request,async()=>({file:path.join(soundDir(owner),clip.key+'.zip'),type:'application/zip'}))
  }
  if (query.has('listen')) return audioResponse(request,async()=>playback(owner,clip))
  return reply(200,clip)
}

let importing = false

export async function POST(request:Request) {
  const h = request.headers
  if (h.get('origin')!==new URL(request.url).protocol+'//'+h.get('host') ||
      (h.has('sec-fetch-site') && h.get('sec-fetch-site')!=='same-origin')) return reply(403)
  const kind = h.get('x-audio-format') || ''
  if (h.get('content-type')!=='application/octet-stream' || !['mp3','m4a','aac'].includes(kind)) return reply(415)
  const length = Number(h.get('content-length'))
  if (!Number.isSafeInteger(length) || length<=0 || length>30*1024**2 || !request.body) return reply(413)
  const user = await identity(request)
  if (!user || String(user.id)!==h.get('x-writer')) return reply(403)
  if (importing) return reply(503)
  importing = true
  try {
    if (!await uploadSpace(dataDir, 'audio')) return reply(507)
    const dir = await prepareDirectory(dataDir,'audio',String(user.id)).catch(()=>null)
    if (!dir) return reply(503)
    const key = randomBytes(16).toString('hex')
    const worker = spawn('/usr/bin/nice',['-n','10','/usr/bin/python3','-IB',path.resolve('scripts/prepare_audio.py'),
      dir,key,kind,String(length)],{env:{LANG:'C',NODE_ENV:'production'},detached:true,stdio:['pipe','ignore','ignore']})
    const done = once(worker,'close').then(([code])=>code,()=>-1)
    const input = request.body.getReader()
    const stop = () => {
      if (worker.pid && worker.exitCode===null && worker.signalCode===null) {
        try { process.kill(-worker.pid,'SIGKILL') } catch {}
      }
      void input.cancel().catch(()=>{})
    }
    const timer = setTimeout(stop,120000)
    request.signal.addEventListener('abort',stop,{once:true})
    worker.stdin.on('error',stop)
    try {
      if (request.signal.aborted) throw Error()
      let count = 0
      for (;;) {
        const {done:finished,value}=await input.read()
        if (finished) break
        count+=value.byteLength
        if (count>length) throw Error()
        const ok = await new Promise<boolean>(resolve=>worker.stdin.write(value,err=>resolve(!err)))
        if (!ok) throw Error()
      }
      if (count!==length) throw Error()
      worker.stdin.end()
      const code = await done
      if (code===3) return reply(507)
      if (code===4) return reply(503)
      if (code!==0) return reply(422)
      const result = await sound(user.id,key)
      return result ? reply(201,result) : reply(500)
    } catch {
      stop()
      await done
      return reply(400)
    } finally {
      request.signal.removeEventListener('abort',stop)
      clearTimeout(timer)
    }
  } finally { importing=false }
}
