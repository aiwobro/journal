import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mediaPolicy as policy,prepareDirectory} from '../../../mediaFiles'
import path from 'node:path'
import {getPayload} from 'payload'
import config,{dataDir} from '@payload-config'
import {relationshipID} from '../../../access'
import {originalResponse,videoResponse} from '../../../audioStream'
import {clip,videoDir,videoFile,videoKey,videoLibrary,videoPoster} from '../../../videoLibrary'

const reply=(status:number,body:object={})=>Response.json(body,{status,headers:policy})
async function identity(request:Request){
  return (await (await getPayload({config})).auth({headers:request.headers})).user
}
export async function GET(request:Request){
  const user=await identity(request)
  const q=new URL(request.url).searchParams
  const owner=relationshipID(q.get('owner')??user?.id)
  if(!user||!owner||(user.role!=='admin'&&user.id!==owner))return reply(404)
  if(!q.has('key')){
    const page=relationshipID(q.get('page')??1)
    if(!page||page>100)return reply(400)
    return reply(200,await videoLibrary(owner,page))
  }
  const item=await clip(owner,q.get('key'))
  if(!item)return reply(404)
  if(q.has('original'))return originalResponse(request,async()=>({
    file:path.join(videoDir(owner),'originals',item.key+'.original'),expectedSize:item.size,type:'application/octet-stream'}))
  if(q.has('play'))return videoResponse(request,async()=>videoFile(owner,item))
  if(q.has('poster'))return videoPoster(owner,item,true)
  return reply(200,item)
}
export const HEAD=GET

let pending=0
export async function POST(request:Request){
  const h=request.headers,url=new URL(request.url),q=url.searchParams
  if(!h.get('host')||h.get('origin')!==url.protocol+'//'+h.get('host')||
      (h.has('sec-fetch-site')&&h.get('sec-fetch-site')!=='same-origin'))return reply(403)
  const action=q.get('action'),key=h.get('x-video-key')
  const size=relationshipID(h.get('x-video-size')),index=Number(q.get('index')??0)
  if(!action||!['start','chunk','finish'].includes(action)||!videoKey(key)||
      !Number.isSafeInteger(index)||index<0||index>=150)return reply(400)
  if(h.get('content-type')!=='application/octet-stream')return reply(415)
  const length=Number(h.get('content-length')),chunk=2*1024**2
  if(!size||size>300*1024**2||!Number.isSafeInteger(length)||
    length!==(action==='start'?64*Math.ceil(size/chunk):action==='chunk'?Math.min(chunk,size-index*chunk):0))return reply(413)
  const user=await identity(request)
  if(!user||h.get('x-writer')!==String(user.id))return reply(403)
  if(pending>=3)return reply(503)
  pending++
  try{
    const dir=await prepareDirectory(dataDir,'video',String(user.id)).catch(()=>null)
    if(!dir)return reply(503)
    const finish=action==='finish'
    // A new, bounded transient scope only for media processing. No shell or service.
    const command=['/usr/bin/nice','-n','14','/usr/bin/python3','-IB',path.resolve('scripts/prepare_video.py'),
      dir,action,key,String(size),String(index)]
    if(finish)command.unshift('/usr/bin/systemd-run','--user','--scope','--quiet','-p','MemoryMax=320M',
      '-p','MemorySwapMax=0','-p','CPUQuota=75%','-p','IOWeight=10','--')
    const proc=spawn(command[0],command.slice(1),{detached:true,stdio:['pipe','pipe','ignore'],
      env:{NODE_ENV:'production',LANG:'C',XDG_RUNTIME_DIR:process.env.XDG_RUNTIME_DIR,DBUS_SESSION_BUS_ADDRESS:process.env.DBUS_SESSION_BUS_ADDRESS}})
    let result=''
    proc.stdout.on('data',b=>{if(result.length<2048)result+=b.toString()})
    const done=once(proc,'close').then(([code])=>code,()=>-1)
    const reader=request.body?.getReader()
    const stop=()=>{
      if(proc.pid&&proc.exitCode===null&&proc.signalCode===null){
        try{process.kill(-proc.pid,'SIGKILL')}catch{}
      }
      void reader?.cancel().catch(()=>{})
    }
    proc.stdin.on('error',()=>{})
    const timer=setTimeout(stop,finish?760000:65000)
    request.signal.addEventListener('abort',stop,{once:true})
    try{
      if(request.signal.aborted)throw Error()
      let total=0
      if(reader)for(;;){
        const part=await reader.read()
        if(part.done)break
        total+=part.value.byteLength
        if(total>length)throw Error()
        const ok=await new Promise<boolean>(resolve=>proc.stdin.write(part.value,e=>resolve(!e)))
        if(!ok)break
      }
      if(total!==length&&proc.exitCode===null)throw Error()
      proc.stdin.end()
      const code=await done
      if(code!==0)return reply(code===4?503:code===3?507:code===5?409:code===2?422:500)
      const data=JSON.parse(result)
      if(data.key)return reply(201,data)
      return reply(finish?409:200,data)
    }catch{
      stop()
      await done
      return reply(400)
    }finally{
      clearTimeout(timer)
      request.signal.removeEventListener('abort',stop)
    }
  }finally{pending--}
}
