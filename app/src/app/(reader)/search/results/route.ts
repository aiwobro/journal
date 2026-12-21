import { publicSearch } from '../../../../publicSearch'
import { terms, kinds, type Scope } from '../../../../searchText'
import { limits } from '../../../../routeLimits'

// Never put search text into URLs, referrers, access logs or a shared cache.
export async function POST(request:Request) {
  const reply=(status:number,data:unknown=null)=>Response.json(data,{status,headers:{
    'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
    'Cross-Origin-Resource-Policy':'same-origin',
  }})
  const site=request.headers.get('sec-fetch-site')
  const size=Number(request.headers.get('content-length'))
  if(site && site!=='same-origin' && site!=='none')return reply(403)
  if(!Number.isInteger(size)||size<=0||size>1024||request.headers.get('content-type')?.split(';')[0]!=='application/json')return reply(400)
  const input=await request.json().catch(()=>null)
  const words=terms(input?.q)
  const scope:Scope=input?.scope??'all'
  const offset=input?.offset??0
  if(!words.length||typeof scope!=='string'||(scope!=='all'&&!Object.hasOwn(kinds,scope))||
    !Number.isSafeInteger(offset)||offset<0||offset>1_000_000)return reply(400)
  const gate=limits.search
  const now=Date.now()
  if(now-gate.start>=60_000){gate.requests=0;gate.start=now}
  if(gate.pending>=2||gate.requests>=90)return reply(429)
  gate.requests++
  gate.pending++
  try {
    const result=await publicSearch(words,scope,offset)
    return result?reply(200,result):reply(409)
  } catch { return reply(503) }
  finally { gate.pending-- }
}
