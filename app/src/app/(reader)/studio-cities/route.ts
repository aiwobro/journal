import { getPayload } from 'payload'
import config from '@payload-config'
import { catalog } from '../../../atlasCatalog'
import type { City } from '../../../travelRules'

export async function POST(req:Request){
  const headers={'Cache-Control':'private, no-store'}
  const cms=await getPayload({config})
  if(!(await cms.auth({headers:req.headers})).user)return new Response(null,{status:404,headers})
  const size=Number(req.headers.get('content-length'))
  if(!size||size>512||req.headers.get('content-type')!=='application/json')return new Response(null,{status:400,headers})
  const input=await req.json().catch(()=>null)
  const q=typeof input?.q==='string'?input.q.trim().toLowerCase().slice(0,60):''
  const {cities,capitals}=catalog()
  const matches:City[]=[]
  if(input?.id&&cities.has(input.id))matches.push(cities.get(input.id)!)
  else if(q){
    for(const city of cities.values()){
      if(city.name.toLowerCase().includes(q)||city.zh.includes(q)){
        matches.push(city)
        if(matches.length>=100)break
      }
    }
    matches.sort((a,b)=>Number(b.zh===q||b.name.toLowerCase()===q)-Number(a.zh===q||a.name.toLowerCase()===q))
  }
  return Response.json(matches.slice(0,20).map(c=>({...c,region:capitals.get(c.code)?.name})),{headers})
}
